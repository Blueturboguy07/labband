// The thin layer between Kotlin, Oboe and the Rust core.
//
// Threads: Kotlin calls open, close and latency from its one command queue. `poll` and `health` can come from
// another thread. The audio callback takes no lock of ours, allocates nothing, writes no log and never enters the JVM.
#include <jni.h>
#include <oboe/Oboe.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "studio_core.h"

namespace {

constexpr int32_t kRate = 48000;
constexpr int32_t kMaxBlock = 4096;
constexpr int kWindow = 16;     // callbacks per look at the input level
constexpr int kDrain = 20;      // callbacks that empty the input at the start (the FullDuplexStream method)
constexpr int kSettle = 32;     // callbacks that measure the normal input level
constexpr int kDebtWindows = 4; // after this many windows, late input is lost input

/// The ways to open the streams. A phone that gives no sound on one way gets the next one (Studio.kt).
/// Fast: low latency. Safe: the plain mixer of Android with large buffers. Old: the same with OpenSL ES, without AAudio.
enum Way { kFast = 0, kSafe = 1, kOld = 2 };
constexpr int32_t kSafeBuffer = 4096;
constexpr int32_t kSafeBlock = 960; // without it one block is half of the buffer, and the start needs 5 s

/// Bursts in the output buffer of the fast way. It only grows, and the next stream starts with it.
std::atomic<int32_t> g_bursts{2};
/// A take runs: the buffer keeps its size, so the take keeps its place in the song.
std::atomic<bool> g_taking{false};

#ifndef NDEBUG
// Tests only: the microphone gives nothing on the first `g_deaf` ways, and each 25th block comes `g_stall` ms late.
std::atomic<int> g_deaf{0}, g_stall{0};
#endif

// One guard for all sessions: sc_process allows one thread at a time.
std::atomic_flag g_in_core = ATOMIC_FLAG_INIT;

/// One output stream with the callback, one input stream that the callback reads without waiting.
///
/// The round trip stays steady because each output frame uses up exactly one input frame. The input that waits after a
/// read (the level) shows a shift between the two streams. The lowest level of a window is free of burst noise:
/// - input came too late: silence goes in, and the same number of late frames is thrown away when they come;
/// - the level stays more than one burst over or under normal: the difference is thrown away or filled with silence.
/// Each of these adds 1 to the xruns.
class Duplex : public oboe::AudioStreamDataCallback, public oboe::AudioStreamErrorCallback {
public:
    explicit Duplex(ScEngine *engine) : engine_(engine) {}

    std::atomic<bool> dead{false};
    std::atomic<bool> steady{false};
    std::atomic<bool> fed{false}; // the microphone gave something
    std::atomic<uint32_t> callbacks{0};
    std::shared_ptr<oboe::AudioStream> out, in;

    /// Without `mic` only the output opens: no permission is needed and the core hears silence.
    static oboe::Result open(const std::shared_ptr<Duplex> &self, bool mic, int way) {
        const bool fast = way == kFast;
        const auto speed = fast ? oboe::PerformanceMode::LowLatency : oboe::PerformanceMode::None;
        // Oboe falls back to Shared by itself.
        const auto sharing = fast ? oboe::SharingMode::Exclusive : oboe::SharingMode::Shared;
        const auto api = way == kOld ? oboe::AudioApi::OpenSLES : oboe::AudioApi::Unspecified;
        self->way_ = way;
        oboe::AudioStreamBuilder output;
        output.setDirection(oboe::Direction::Output)
            ->setFormat(oboe::AudioFormat::Float)
            ->setFormatConversionAllowed(true)
            ->setChannelCount(2)
            ->setSampleRate(kRate)
            // The system converts the rate, not Oboe.
            ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::None)
            ->setAudioApi(api)
            ->setPerformanceMode(speed)
            ->setSharingMode(sharing)
            ->setUsage(oboe::Usage::Media)
            ->setContentType(oboe::ContentType::Music)
            ->setDataCallback(std::static_pointer_cast<oboe::AudioStreamDataCallback>(self))
            ->setErrorCallback(std::static_pointer_cast<oboe::AudioStreamErrorCallback>(self));
        if (!fast) output.setBufferCapacityInFrames(kSafeBuffer * 2);
        // Space for `tune`: some phones give only two bursts. The buffer itself starts small, so the delay stays the same.
        // OpenSL ES fills all the space, so old phones keep their size.
        else if (oboe::AudioStreamBuilder::isAAudioRecommended()) output.setBufferCapacityInFrames(kSafeBuffer);
        if (way == kSafe) output.setFramesPerDataCallback(kSafeBlock); // OpenSL ES takes short blocks by itself
        oboe::Result result = output.openStream(self->out);
        if (result != oboe::Result::OK) return result;
        const int32_t burst = std::max(1, self->out->getFramesPerBurst());
        self->out->setBufferSizeInFrames(fast ? burst * g_bursts.load() : std::max(burst * 4, kSafeBuffer));
        if (!mic) {
            if (self->out->getSampleRate() != kRate || self->out->getChannelCount() != 2 ||
                self->out->getFormat() != oboe::AudioFormat::Float) return oboe::Result::ErrorInvalidFormat;
            self->phase_ = Phase::Listen; // steady with the first callback
            return self->out->requestStart();
        }

        oboe::AudioStreamBuilder input;
        input.setDirection(oboe::Direction::Input)
            ->setFormat(oboe::AudioFormat::Float)
            ->setFormatConversionAllowed(true)
            ->setChannelCount(1)
            ->setSampleRate(kRate)
            ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::None)
            ->setAudioApi(api)
            ->setPerformanceMode(speed)
            ->setSharingMode(sharing)
            // Made for live singing: the low-latency path without echo cancel, noise suppression or automatic gain.
            // Unprocessed is optional on phones and often very quiet. Oboe uses VoiceRecognition before Android 10.
            // The other ways take VoiceRecognition: each phone must have it, also without those three.
            ->setInputPreset(fast ? oboe::InputPreset::VoicePerformance : oboe::InputPreset::VoiceRecognition)
            // Android gives the fast path only up to 4096 frames.
            ->setBufferCapacityInFrames(fast ? std::min(self->out->getBufferCapacityInFrames() * 2, 4096) : kSafeBuffer * 4);
        result = input.openStream(self->in);
        if (result != oboe::Result::OK) return result;
        if (self->out->getSampleRate() != kRate || self->in->getSampleRate() != kRate ||
            self->out->getChannelCount() != 2 || self->in->getChannelCount() != 1 ||
            self->out->getFormat() != oboe::AudioFormat::Float || self->in->getFormat() != oboe::AudioFormat::Float) {
            return oboe::Result::ErrorInvalidFormat;
        }
        self->input_burst_ = std::max(1, self->in->getFramesPerBurst());
        result = self->in->requestStart();
        if (result != oboe::Result::OK) return result;
        return self->out->requestStart();
    }

    void close() {
        // The output first: after its close no callback runs, so nobody reads the input.
        if (out) { out->stop(); out->close(); }
        if (in) { in->stop(); in->close(); }
        out.reset();
        in.reset();
    }

    /// The round trip in ms. Both parts are read at the same moment, so the place inside a block cancels out.
    double latency() {
        if (!out) return 0;
        if (!in) {
            auto o = out->calculateLatencyMillis();
            return o && o.value() > 0 ? o.value() : out->getBufferSizeInFrames() * 1000.0 / kRate;
        }
        std::vector<double> all;
        for (int i = 0; i < 15; i++) {
            auto o = out->calculateLatencyMillis();
            auto n = in->calculateLatencyMillis();
            if (o && n) {
                const double sum = o.value() + n.value();
                if (o.value() > 0 && n.value() > 0 && sum < 1000) all.push_back(sum);
            }
            std::this_thread::sleep_for(std::chrono::milliseconds(7));
        }
        if (all.size() >= 5) {
            std::sort(all.begin(), all.end());
            return all[all.size() / 2];
        }
        const int32_t frames = out->getBufferSizeInFrames() + out->getFramesPerBurst() + normal_.load() + 2 * input_burst_;
        return frames * 1000.0 / kRate;
    }

    std::string describe() {
        if (!out) return "{}";
        auto part = [](oboe::AudioStream &s) {
            return std::string("{\"api\":\"") + oboe::convertToText(s.getAudioApi()) + "\",\"sharing\":\"" +
                   oboe::convertToText(s.getSharingMode()) + "\",\"performance\":\"" +
                   oboe::convertToText(s.getPerformanceMode()) + "\",\"burst\":" + std::to_string(s.getFramesPerBurst()) +
                   ",\"buffer\":" + std::to_string(s.getBufferSizeInFrames()) +
                   ",\"device\":" + std::to_string(s.getDeviceId()) + "}";
        };
        return "{\"way\":" + std::to_string(way_) + ",\"output\":" + part(*out) + ",\"input\":" + (in ? part(*in) : std::string("null")) +
               ",\"inputLevel\":" + std::to_string(normal_.load()) + ",\"xruns\":" + std::to_string(seen_.load()) +
               ",\"load\":" + std::to_string(load_.load()) + "}";
    }

    oboe::DataCallbackResult onAudioReady(oboe::AudioStream *stream, void *data, int32_t frames) override {
        auto *output = static_cast<float *>(data);
        if (g_in_core.test_and_set(std::memory_order_acquire)) {
            std::memset(output, 0, sizeof(float) * 2 * static_cast<size_t>(frames));
            return oboe::DataCallbackResult::Continue;
        }
        const auto begin = std::chrono::steady_clock::now();
#ifndef NDEBUG
        if (g_stall.load() > 0 && callbacks.load() % 25 == 24) std::this_thread::sleep_for(std::chrono::milliseconds(g_stall.load()));
#endif
        const bool have_input = align(frames);
        for (int32_t done = 0; done < frames;) {
            const int32_t n = std::min(frames - done, kMaxBlock);
            if (have_input) fill(n);
            sc_process(engine_, have_input ? block_ : nullptr, output + done * 2, static_cast<uint32_t>(n));
            done += n;
        }
        if (have_input) watch(stream);
        if (phase_ == Phase::Listen) steady.store(true);
        tune(stream, begin, frames);
        g_in_core.clear(std::memory_order_release);
        callbacks.fetch_add(1, std::memory_order_relaxed);
        return oboe::DataCallbackResult::Continue;
    }

    void onErrorAfterClose(oboe::AudioStream *, oboe::Result) override { dead.store(true); }

private:
    /// A buffer that ran empty grows by one burst, up to its end (the method of oboe::LatencyTuner). Before, a phone that
    /// came late now and then broke the sound for the whole song.
    void tune(oboe::AudioStream *stream, std::chrono::steady_clock::time_point begin, int32_t frames) {
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
        busiest_ = std::max(busiest_, ms * kRate / 10.0 / std::max(1, frames)); // percent of the time that the block lasts
        if (++tunes_ < kWindow) return;
        tunes_ = 0;
        load_.store(static_cast<int32_t>(busiest_), std::memory_order_relaxed);
        busiest_ = 0;
        auto count = stream->getXRunCount();
        if (!count || count.value() <= seen_.load(std::memory_order_relaxed)) return;
        seen_.store(count.value(), std::memory_order_relaxed);
        if (way_ != kFast || g_taking.load(std::memory_order_relaxed)) return;
        const int32_t burst = std::max(1, stream->getFramesPerBurst()), size = stream->getBufferSizeInFrames() + burst;
        if (size > stream->getBufferCapacityInFrames()) return;
        stream->setBufferSizeInFrames(size);
        g_bursts.store(size / burst, std::memory_order_relaxed);
    }
    int32_t read(float *to, int32_t frames) {
#ifndef NDEBUG
        if (way_ < g_deaf.load()) return 0;
#endif
        auto result = in->read(to, frames, 0);
        if (!result) { dead.store(true, std::memory_order_relaxed); return 0; }
        return result.value();
    }
    int32_t available() {
        auto result = in->getAvailableFrames();
        return result ? std::max(0, result.value()) : 0;
    }
    int32_t drop(int32_t frames) {
        int32_t dropped = 0;
        while (dropped < frames) {
            const int32_t got = read(block_, std::min(frames - dropped, kMaxBlock));
            if (got <= 0) break;
            dropped += got;
        }
        return dropped;
    }

    /// The start: empty the input, let it fill again to one burst over the need, then measure the normal level.
    bool align(int32_t frames) {
        if (phase_ == Phase::Run || phase_ == Phase::Settle) return true;
        if (phase_ == Phase::Listen) return false;
        if (phase_ == Phase::Drain) {
            // Count only after the first input came.
            const bool got = drop(kRate) > 0;
            if (got) { drained_++; fed.store(true, std::memory_order_relaxed); }
            if (drained_ >= kDrain) phase_ = Phase::Fill;
            return false;
        }
        if (available() < frames + input_burst_) return false;
        phase_ = Phase::Settle;
        lowest_ = INT32_MAX;
        turns_ = 0;
        return true;
    }

    /// Exactly `frames` of input in `block_`.
    void fill(int32_t frames) {
        int32_t have = std::min(pad_, frames);
        std::memset(block_, 0, sizeof(float) * static_cast<size_t>(have));
        pad_ -= have;
        while (have < frames) {
            const int32_t got = read(block_ + have, frames - have);
            if (got <= 0) break;
            have += got;
        }
        if (have < frames) {
            const int32_t missing = frames - have;
            std::memset(block_ + have, 0, sizeof(float) * static_cast<size_t>(missing));
            late_ += missing;
            late_windows_ = 0;
            // The level is empty now. That says nothing about the shift, so measure again later.
            skip_ = 4;
            sc_add_xruns(engine_, 1);
        }
    }

    void watch(oboe::AudioStream *stream) {
        if (skip_ > 0) { skip_--; turns_ = 0; lowest_ = INT32_MAX; return; }
        lowest_ = std::min(lowest_, available());
        if (++turns_ < (phase_ == Phase::Settle ? kSettle : kWindow)) return;
        const int32_t lowest = lowest_;
        lowest_ = INT32_MAX;
        turns_ = 0;
        auto count = stream->getXRunCount();
        const int32_t xruns = count ? count.value() : 0;
        if (phase_ == Phase::Settle) {
            phase_ = Phase::Run;
            normal_.store(lowest, std::memory_order_relaxed);
            late_ = 0;
            output_xruns_ = xruns;
            steady.store(true);
            return;
        }
        if (xruns > output_xruns_) sc_add_xruns(engine_, static_cast<uint32_t>(xruns - output_xruns_));
        output_xruns_ = xruns;

        const int32_t extra = lowest - normal_.load(std::memory_order_relaxed);
        if (late_ > 0 && extra * 2 >= late_) { // the late frames came
            drop(late_); // counted when it was missing
            late_ = 0;
        } else if (extra > input_burst_) {
            drop(extra);
            late_ = 0;
            sc_add_xruns(engine_, 1);
        } else if (extra < -input_burst_) {
            pad_ = -extra;
            late_ = 0;
            sc_add_xruns(engine_, 1);
        } else if (late_ > 0 && ++late_windows_ >= kDebtWindows) {
            late_ = 0;
        }
    }

    enum class Phase { Drain, Fill, Settle, Run, Listen };

    ScEngine *engine_;
    int way_ = kFast;
    int32_t input_burst_ = 1;
    std::atomic<int32_t> normal_{0};
    std::atomic<int32_t> seen_{0}; // empty buffers of the output
    std::atomic<int32_t> load_{0}; // the slowest block of the last window, in percent of its length
    // Only the callback uses the rest.
    Phase phase_ = Phase::Drain;
    int drained_ = 0;
    int turns_ = 0;
    int late_windows_ = 0;
    int skip_ = 0;
    int32_t lowest_ = INT32_MAX;
    int32_t late_ = 0;
    int32_t pad_ = 0;
    int32_t output_xruns_ = 0;
    int tunes_ = 0;
    double busiest_ = 0;
    float block_[kMaxBlock] = {};
};

std::mutex g_lock; // guards g_duplex, never taken by the callback
std::shared_ptr<Duplex> g_duplex;

std::shared_ptr<Duplex> current() {
    std::lock_guard<std::mutex> hold(g_lock);
    return g_duplex;
}

void close_current() {
    std::shared_ptr<Duplex> old;
    {
        std::lock_guard<std::mutex> hold(g_lock);
        old.swap(g_duplex);
    }
    if (old) old->close();
}

// Bytes, not Java strings: JNI strings are not real UTF-8, and a beat name can hold an emoji.
jbyteArray to_java(JNIEnv *env, const char *text) {
    const auto size = static_cast<jsize>(std::strlen(text));
    jbyteArray array = env->NewByteArray(size);
    if (array) env->SetByteArrayRegion(array, 0, size, reinterpret_cast<const jbyte *>(text));
    return array;
}
std::string from_java(JNIEnv *env, jbyteArray array) {
    std::string text(static_cast<size_t>(env->GetArrayLength(array)), '\0');
    env->GetByteArrayRegion(array, 0, static_cast<jsize>(text.size()), reinterpret_cast<jbyte *>(text.data()));
    return text;
}
jbyteArray give(JNIEnv *env, char *text) {
    if (!text) return to_java(env, "{}");
    jbyteArray array = to_java(env, text);
    sc_string_free(text);
    return array;
}
ScEngine *engine(jlong handle) { return reinterpret_cast<ScEngine *>(handle); }

} // namespace

#define STUDIO(result, name) extern "C" JNIEXPORT result JNICALL Java_com_publikhq_soundtest_Native_##name

STUDIO(jlong, create)(JNIEnv *env, jclass, jbyteArray dir) {
    return reinterpret_cast<jlong>(sc_create(from_java(env, dir).c_str()));
}
STUDIO(jbyteArray, command)(JNIEnv *env, jclass, jlong handle, jbyteArray json) {
    return give(env, sc_command(engine(handle), from_java(env, json).c_str()));
}
STUDIO(jbyteArray, poll)(JNIEnv *env, jclass, jlong handle) { return give(env, sc_poll(engine(handle))); }

/// Opens and starts the streams. Returns null, or the reason of the failure.
STUDIO(jstring, open)(JNIEnv *env, jclass, jlong handle, jboolean mic, jint way) {
    close_current();
    auto duplex = std::make_shared<Duplex>(engine(handle));
    const oboe::Result result = Duplex::open(duplex, mic, way);
    if (result != oboe::Result::OK) {
        duplex->close();
        return env->NewStringUTF(oboe::convertToText(result));
    }
    {
        std::lock_guard<std::mutex> hold(g_lock);
        g_duplex = duplex;
    }
    // A command that comes next must find a steady stream. When nothing comes in 2 s, the next way gets its turn.
    // A stream that runs gets up to 5 s: Bluetooth has long blocks, and the start needs about 55 of them.
    for (int i = 0; i < 500 && !duplex->steady.load() && !duplex->dead.load(); i++) {
        if (i >= 200 && !duplex->fed.load()) break;
        std::this_thread::sleep_for(std::chrono::milliseconds(10));
    }
    if (!duplex->steady.load()) {
        const char *reason = duplex->dead.load() ? "dead" : duplex->callbacks.load() == 0 ? "no_output" : duplex->fed.load() ? "not_steady" : "no_input";
        close_current();
        return env->NewStringUTF(reason);
    }
    return nullptr;
}
STUDIO(void, taking)(JNIEnv *, jclass, jboolean on) { g_taking.store(on); }
#ifndef NDEBUG
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_set(JNIEnv *, jclass, jint deaf, jint stall, jint bursts) {
    g_deaf.store(deaf);
    g_stall.store(stall);
    g_bursts.store(bursts);
}
#endif
STUDIO(void, close)(JNIEnv *, jclass) { close_current(); }

/// The number of callbacks of the current stream, or -1 when the stream is dead or closed.
STUDIO(jlong, health)(JNIEnv *, jclass) {
    auto duplex = current();
    if (!duplex || duplex->dead.load()) return -1;
    return duplex->callbacks.load();
}
STUDIO(jdouble, latency)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex ? duplex->latency() : 0;
}
STUDIO(jint, outputDevice)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex && duplex->out ? duplex->out->getDeviceId() : 0;
}
STUDIO(jbyteArray, describe)(JNIEnv *env, jclass) {
    auto duplex = current();
    return to_java(env, duplex ? duplex->describe().c_str() : "{}");
}

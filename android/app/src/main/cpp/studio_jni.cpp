// The thin layer between Kotlin, Oboe and the Rust core.
//
// Threads: Kotlin calls open, close and latency from its one command queue. `poll` and `health` can come from
// another thread. The audio callback takes no lock of ours, allocates nothing, writes no log and never enters the JVM.
#include <jni.h>
#include <oboe/Oboe.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstring>
#include <ctime>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "input_channel.h"
#include "studio_core.h"

namespace {

constexpr int32_t kRate = 48000;
constexpr int32_t kMaxBlock = 4096;
constexpr int kWindow = 16;     // callbacks per look at the input level
constexpr int kDrain = 20;      // callbacks that empty the input at the start (the FullDuplexStream method)
constexpr int kSettle = 32;     // callbacks that measure the normal input level
constexpr int kDebtWindows = 4; // after this many windows, late input is lost input
constexpr int kRepeated = 3;    // from this late moment on, the input cushion grows for good
constexpr int32_t kCushionEnd = 1536; // so much can it grow (32 ms); the input has space for 4096 frames
constexpr int32_t kSafeCushion = 7200; // the same on the ways with a large input (150 ms). A moto g(10) had 813 holes, because 32 ms was not enough

int64_t nanos(int64_t frames) { return frames * 1'000'000'000 / kRate; }
int64_t now_ns() { return std::chrono::duration_cast<std::chrono::nanoseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

/// The ways to open the streams. A phone that gives no sound on one way gets the next one (Studio.kt).
/// Fast: low latency. Safe: the plain mixer of Android with large buffers. Old: the same with OpenSL ES, without AAudio.
/// Shared: like fast, but Android writes to the sound chip and not the app. For phones whose exclusive way breaks the sound.
enum Way { kFast = 0, kSafe = 1, kOld = 2, kShared = 3 };
constexpr int32_t kSafeBuffer = 4096;
constexpr int32_t kSafeBlock = 960; // without it one block is half of the buffer, and the start needs 5 s
constexpr int32_t kFastEnd = 2048; // the output buffer of the fast ways does not grow over this, or over 4 bursts
constexpr double kLook = 100;      // ms between two looks at the gaps of the output
constexpr double kCalm = 10000;    // ms without a gap: the way is good
constexpr int kGiveUp = 20;        // looks with a gap and no calm between them: a larger buffer does not help
constexpr int32_t kBehind = 1920;  // so much input waits in a take (40 ms): the phone is too slow for the song
constexpr int32_t kPiece = 256;    // after so many frames of a take, the app looks at the input again
constexpr int32_t kStore = 65536;  // input that waits in the app, because the phone keeps only 4096 frames
constexpr int32_t kHeadset = 960;  // Bluetooth takes its groups up to 20 ms and more beside their time, so at least so much input always waits
constexpr int32_t kFade = 192;     // the song goes to silence in 4 ms: a hard edge cracks
constexpr int64_t kTooEarly = 500'000'000; // ns: a frame that needs longer from the microphone to the app has a wrong time
constexpr int64_t kTooLate = 5'000'000;    // ns: nobody hears a frame after it is here, but the clock of a phone can shake
constexpr int kAfterTake = 2;      // the buffer grows by up to this many bursts after a take with gaps

/// Bursts in the output buffer of the fast way. It only grows, and the next stream starts with it.
std::atomic<int32_t> g_bursts{2};
/// Frames that the input cushion grew, because the input came late again and again. The next stream starts with it.
std::atomic<int32_t> g_cushion{0};
/// The same for Bluetooth: a cable and the loudspeaker do not get its large cushion.
std::atomic<int32_t> g_far{0};
/// The way of the last stream. Another way starts with small buffers.
std::atomic<int> g_way{kFast};
/// A take runs: the output buffer keeps its size, so the take keeps its place in the song.
std::atomic<bool> g_taking{false};
/// The song that plays goes on in the next stream: it comes up from silence there, as it went down in the old one (`soften`).
std::atomic<bool> g_rise{false};
/// The Bluetooth devices that are connected now. Only the queue of Kotlin reads and writes it, like `open`.
std::vector<int32_t> g_radio;
/// The next stream plays behind another app. It has another way, and the way of the front keeps what it learned about its buffers.
std::atomic<bool> g_rest{false};

/// The loudest sample of the last 10 to 20 s, and since the start of the app. For bug reports: only the callback writes.
struct Loud {
    std::atomic<float> now{0}, before{0}, ever{0};
    float hear(const float *samples, int32_t count) {
        float top = 0;
        for (int32_t i = 0; i < count; i++) top = std::max(top, std::fabs(samples[i]));
        now.store(std::max(now.load(std::memory_order_relaxed), top), std::memory_order_relaxed);
        ever.store(std::max(ever.load(std::memory_order_relaxed), top), std::memory_order_relaxed);
        return top;
    }
    void turn() { before.store(now.exchange(0)); }
    std::string json() const { return "[" + std::to_string(std::max(now.load(), before.load())) + "," + std::to_string(ever.load()) + "]"; }
};
Loud g_out, g_in;

#ifndef NDEBUG
// Tests only: the microphone gives nothing on the first `g_deaf` ways, and each 25th block comes `g_stall` ms late.
// The microphone gives only zeros on the first `g_mute` ways.
// For 10 of 50 blocks the newest `g_hold` frames of the microphone are not there yet. The fast way counts a gap for each block.
// On the first `g_ends` ways Android asks for `g_blocks` blocks of sound and then for no more, without an error.
// With `g_output`, the stream says that it plays on this device.
std::atomic<int> g_deaf{0}, g_stall{0}, g_hold{0}, g_mute{0}, g_ends{0}, g_blocks{0}, g_output{0};
std::atomic<bool> g_ghosts{false};
#endif

// One guard for all sessions: sc_process allows one thread at a time.
std::atomic_flag g_in_core = ATOMIC_FLAG_INIT;

/// One output stream with the callback, one input stream that the callback reads without waiting.
///
/// The round trip stays steady because each output frame uses up exactly one input frame. The input that waits after a
/// read (the level) shows a shift between the two streams. The lowest level of a window is free of burst noise:
/// - input came too late: silence goes in, and the same number of late frames is thrown away when they come. In a take,
///   and when it happens again and again, the late frames stay: the level grows, and the silence is not in the take;
/// - the level stays more than one burst over or under normal: the difference is thrown away or filled with silence.
///   In a take nothing is thrown away: the song jumps.
/// Each of these adds 1 to the xruns.
///
/// A phone that is too slow for the song (`behind`) leaves out parts of the song in a take, and never a part of the
/// voice: the take gets all the input, and the song stays in time with it.
class Duplex : public oboe::AudioStreamDataCallback, public oboe::AudioStreamErrorCallback {
public:
    explicit Duplex(ScEngine *engine) : engine_(engine) {}

    std::atomic<bool> dead{false};
    std::atomic<bool> steady{false};
    std::atomic<bool> fed{false}; // the microphone gave something
    std::atomic<uint32_t> callbacks{0};
    std::shared_ptr<oboe::AudioStream> out, in;

    /// Without `mic` only the output opens: no permission is needed and the core hears silence.
    /// `device`: the microphone that the user chose, or 0.
    /// `channels`: 1 for the phone itself, 2 for a USB microphone or a box, or all of it when the user chose another `channel` than the first one (input_channel.h).
    static oboe::Result open(const std::shared_ptr<Duplex> &self, bool mic, int way, int32_t device, int32_t channels = 1, int32_t channel = 1) {
        const bool fast = way == kFast || way == kShared;
        if (!g_rest.load() && g_way.exchange(way) != way) { g_bursts.store(2); g_cushion.store(0); g_far.store(0); }
        const auto speed = fast ? oboe::PerformanceMode::LowLatency : oboe::PerformanceMode::None;
        // Oboe falls back to Shared by itself.
        const auto sharing = way == kFast ? oboe::SharingMode::Exclusive : oboe::SharingMode::Shared;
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
        // Bluetooth: Android gives the plain mixer, also on the fast ways. It takes the song in large groups, so the input needs the space of the plain way.
        const bool plain = self->plain_ = !fast || self->out->getPerformanceMode() != oboe::PerformanceMode::LowLatency;
        // A phone that does not say where it plays: Bluetooth comes first (Route.kt).
        const int32_t place = self->out->getDeviceId();
        self->radio_ = plain && !g_radio.empty() && (place <= 0 || std::find(g_radio.begin(), g_radio.end(), place) != g_radio.end());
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
            ->setChannelCount(channels)
            ->setSampleRate(kRate)
            ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::None)
            ->setAudioApi(api)
            ->setPerformanceMode(plain ? oboe::PerformanceMode::None : speed)
            ->setSharingMode(sharing)
            // The same on all ways, and the same as BandLab. Android asks each phone for one level here (90 dB SPL = RMS 2500 of
            // 32768) and for no noise suppression and no automatic gain: Compatibility Definition 5.4.2. It is the normal preset
            // of AAudio and Oboe, "the lowest latency on many platforms". VoicePerformance has no rule for the level: on Samsung
            // phones a voice was at -30 to -67 dB (report 198e9858). Unprocessed can be missing, and it is often very quiet.
            ->setInputPreset(oboe::InputPreset::VoiceRecognition)
            // Android gives the fast path only up to 4096 frames.
            ->setBufferCapacityInFrames(!plain ? std::min(self->out->getBufferCapacityInFrames() * 2, 4096) : kSafeBuffer * 4);
        if (device > 0) input.setDeviceId(device); // OpenSL ES does not know it
        result = input.openStream(self->in);
        if (result != oboe::Result::OK) return result;
        if (self->out->getSampleRate() != kRate || self->in->getSampleRate() != kRate ||
            self->out->getChannelCount() != 2 || self->in->getChannelCount() != channels ||
            self->out->getFormat() != oboe::AudioFormat::Float || self->in->getFormat() != oboe::AudioFormat::Float) {
            return oboe::Result::ErrorInvalidFormat;
        }
        if (channels > 1) self->wide_.resize(static_cast<size_t>(kMaxBlock * channels));
        self->channel_ = channel;
        self->input_burst_ = std::max(1, self->in->getFramesPerBurst());
        self->end_ = std::clamp(self->in->getBufferCapacityInFrames() / 2 - self->input_burst_, 0, plain ? kSafeCushion : kCushionEnd);
        self->grown_ = self->base_ = std::min((self->radio_ ? g_far : g_cushion).load(), self->end_);
        result = self->in->requestStart();
        if (result != oboe::Result::OK) return result;
        return self->out->requestStart();
    }

    /// The song goes down to silence and stands still at that place. Comes back when the phone has played all of it.
    void soften() {
        down_.store(true);
        for (int i = 0; i < 60 && !gone_.load() && !dead.load(); i++) std::this_thread::sleep_for(std::chrono::milliseconds(5));
        if (out) std::this_thread::sleep_for(std::chrono::milliseconds(std::min(200, out->getBufferSizeInFrames() * 1000 / kRate)));
    }

    void close() {
        // The output first: after its close no callback runs, so nobody reads the input.
        if (out) { out->stop(); out->close(); }
        if (in) { in->stop(); in->close(); }
        out.reset();
        in.reset();
    }

    /// 1: the round trip is not the same as at the last `latency`. 2: the output has gaps again and again, and a larger buffer does not help.
    int news() { return (moved_.load() ? 1 : 0) | (broken_.load() ? 2 : 0); }

    /// The round trip in ms. Both parts are read at the same moment, so the place inside a block cancels out.
    double latency() {
        moved_.store(waits_.load()); // then measure again a little later
        own_ = -1;
        if (!out) return 0;
        if (!in) {
            auto o = out->calculateLatencyMillis();
            return o && o.value() > 0 ? o.value() : out->getBufferSizeInFrames() * 1000.0 / kRate;
        }
        int64_t zero = begun_.load();
        std::vector<double> all;
        for (int i = 0; i < 35; i++) {
            auto o = out->calculateLatencyMillis();
            auto n = in->calculateLatencyMillis();
            if (o && n) {
                const double sum = o.value() + n.value() + kept_.load(std::memory_order_relaxed) * 1000.0 / kRate;
                if (o.value() > 0 && n.value() > 0 && sum < 1000) all.push_back(sum);
            }
            // The blocks can come each time just before the microphone gives a large group. Here the app also looks between them.
            zero = std::min(zero, now_ns() - nanos(in->getFramesWritten()));
            looked_zero_.store(zero, std::memory_order_relaxed);
            std::this_thread::sleep_for(std::chrono::milliseconds(3));
        }
        if (front_.load() > 0) own_ = front_.load() * 1000 / kRate - static_cast<double>(zero) / 1e6;
        if (all.size() >= 12) {
            std::sort(all.begin(), all.end());
            return all[all.size() / 2];
        }
        const int32_t frames = out->getBufferSizeInFrames() + out->getFramesPerBurst() + normal_.load() + 2 * input_burst_;
        return frames * 1000.0 / kRate;
    }

    /// The part of the last `latency` that the app makes itself, or -1: from the moment when a frame of the microphone is here to the
    /// moment when the output takes the frame of the song beside it. It comes from the blocks, not from the report of the phone: with Bluetooth that report jumps by hundreds of ms while the true delay stays. On the plain way it has the part after
    /// the mixer only when the sound chip gives its time just then (ExtendedTimestamp::getBestTimestamp of Android). Only a change of it says something.
    double own() const { return own_; }

    /// Asks the phone when the microphone heard its frames. Not in the callback: old ways of Android take a lock for it.
    void look() {
        if (!in) return;
        auto stamp = in->getTimestamp(CLOCK_MONOTONIC);
        told_.store(stamp && stamp.value().timestamp > 0 ? stamp.value().timestamp - nanos(stamp.value().position) : INT64_MIN, std::memory_order_relaxed);
    }

    /// The part of it from the core to the loudspeaker: so late does the player hear the song.
    double play_latency() {
        if (!out) return 0;
        auto o = out->calculateLatencyMillis();
        return o && o.value() > 0 && o.value() < 1000 ? o.value() : out->getBufferSizeInFrames() * 1000.0 / kRate;
    }

    std::string describe() {
        if (!out) return "{}";
        auto part = [](oboe::AudioStream &s) {
            return std::string("{\"api\":\"") + oboe::convertToText(s.getAudioApi()) + "\",\"sharing\":\"" +
                   oboe::convertToText(s.getSharingMode()) + "\",\"performance\":\"" +
                   oboe::convertToText(s.getPerformanceMode()) + "\",\"burst\":" + std::to_string(s.getFramesPerBurst()) +
                   ",\"buffer\":" + std::to_string(s.getBufferSizeInFrames()) + ",\"channels\":" + std::to_string(s.getChannelCount()) +
                   ",\"device\":" + std::to_string(s.getDeviceId()) + "}";
        };
        return "{\"way\":" + std::to_string(way_) + ",\"output\":" + part(*out) + ",\"input\":" + (in ? part(*in) : std::string("null")) +
               ",\"inputLevel\":" + std::to_string(normal_.load()) + ",\"xruns\":" + std::to_string(seen_.load()) +
               ",\"holes\":" + std::to_string(holes_.load()) +
               ",\"leftOut\":" + std::to_string(left_out_.load() * 1000 / kRate) +
               ",\"load\":" + std::to_string(load_.load()) +
               ",\"stampMs\":" + std::to_string(early_.load()) +
               ",\"heard\":" + (sound_.load() ? "true" : "false") + ",\"loudOut\":" + g_out.json() + ",\"loudIn\":" + g_in.json() + "}";
    }

    oboe::DataCallbackResult onAudioReady(oboe::AudioStream *stream, void *data, int32_t frames) override {
        auto *output = static_cast<float *>(data);
#ifndef NDEBUG
        if (way_ < g_ends.load() && static_cast<int>(callbacks.load()) >= g_blocks.load()) {
            std::memset(output, 0, sizeof(float) * 2 * static_cast<size_t>(frames));
            return oboe::DataCallbackResult::Continue;
        }
#endif
        if (gone_.load(std::memory_order_relaxed) || g_in_core.test_and_set(std::memory_order_acquire)) {
            std::memset(output, 0, sizeof(float) * 2 * static_cast<size_t>(frames));
            return oboe::DataCallbackResult::Continue;
        }
        const auto begin = std::chrono::steady_clock::now();
#ifndef NDEBUG
        if (g_stall.load() > 0 && callbacks.load() % 25 == 24) std::this_thread::sleep_for(std::chrono::milliseconds(g_stall.load()));
#endif
        const bool have_input = align(frames);
        if (have_input) { // the first blocks only fill the buffer, before the headset plays
            // A block comes when the output has space for it, or later. The earliest one shows when the output takes the song.
            newest_ = std::min(newest_, static_cast<int64_t>(frames_at(begin)) - sent_.load(std::memory_order_relaxed));
            soon_.store(std::min(newest_, older_), std::memory_order_relaxed);
            if (++leads_ % 512 == 0) { older_ = newest_; newest_ = INT64_MAX; } // the two clocks do not run the same
        }
        sent_.fetch_add(frames, std::memory_order_relaxed);
        if (have_input) clock();
        const bool silent = have_input && behind(begin, frames);
        if (silent) quiet(output, frames);
        for (int32_t done = 0; done < frames;) {
            int32_t n = std::min(frames - done, kMaxBlock);
            if (have_input) n = fill(n);
#ifndef NDEBUG
            if (have_input && way_ < g_mute.load()) std::memset(block_, 0, sizeof(float) * static_cast<size_t>(n));
#endif
            if (silent) hear(n);
            else if (!have_input) {
                sc_input_time(engine_, now_ns());
                sc_process(engine_, nullptr, output + done * 2, static_cast<uint32_t>(n));
            } else for (int32_t k = 0; k < n; k += kPiece) {
                sc_input_time(engine_, zero_ + nanos(from_ + k));
                if (channel_ == INPUT_STEREO) sc_input_right(engine_, right_ + k, static_cast<uint32_t>(std::min(kPiece, n - k)));
                sc_process(engine_, block_ + k, output + (done + k) * 2, static_cast<uint32_t>(std::min(kPiece, n - k)));
                store();
            }
            g_out.hear(output + done * 2, n * 2);
            if (have_input && g_in.hear(block_, n) > 0) sound_.store(true, std::memory_order_relaxed);
            done += n;
        }
        if (!silent && frames > 0) { land(output, frames); fade_ = kFade; std::copy_n(output + (frames - 1) * 2, 2, last_); }
        for (int32_t i = 0; i < frames && rise_ < kFade; i++, rise_++) for (int side = 0; side < 2; side++) output[i * 2 + side] *= static_cast<float>(rise_) / kFade;
        if (down_.load(std::memory_order_relaxed)) {
            const int32_t n = std::min(frames, kFade);
            for (int32_t i = 1; i <= n; i++) for (int side = 0; side < 2; side++) output[(frames - i) * 2 + side] *= static_cast<float>(i - 1) / n;
            gone_.store(true);
        }
        if ((played_ += frames) >= 10 * kRate) { played_ = 0; g_out.turn(); g_in.turn(); before_zero_ = now_zero_; now_zero_ = INT64_MAX; }
        if (have_input) watch(stream, begin, frames);
        if (phase_ == Phase::Listen) steady.store(true);
        tune(stream, begin, frames);
        kept_.store(stored_, std::memory_order_relaxed);
        if (have_input) {
            front_.store(static_cast<double>(sent_.load(std::memory_order_relaxed) + soon_.load(std::memory_order_relaxed) + stream->getBufferSizeInFrames() - next()), std::memory_order_relaxed);
            begun_.store(std::min(now_zero_, before_zero_), std::memory_order_relaxed);
        }
        waits_.store(gap_ > 0 || pad_ > 0 || late_ > 0 || (plain_ && leads_ < 128), std::memory_order_relaxed);
        g_in_core.clear(std::memory_order_release);
        callbacks.fetch_add(1, std::memory_order_relaxed);
        return oboe::DataCallbackResult::Continue;
    }

    void onErrorAfterClose(oboe::AudioStream *, oboe::Result) override { dead.store(true); }

private:
    static double frames_at(std::chrono::steady_clock::time_point t) { return std::chrono::duration<double>(t.time_since_epoch()).count() * kRate; }
    /// A buffer that ran empty grows by one burst, up to its end (the method of oboe::LatencyTuner). Before, a phone that
    /// came late now and then broke the sound for the whole song.
    /// After one long stop, each block counts as a gap until the app has caught up. That is not a reason for a larger buffer.
    void tune(oboe::AudioStream *stream, std::chrono::steady_clock::time_point begin, int32_t frames) {
        const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - begin).count();
        busiest_ = std::max(busiest_, ms * kRate / 10.0 / std::max(1, frames)); // percent of the time that the block lasts
        made_ += frames;
        if (++tunes_ < kWindow) return;
        tunes_ = 0;
        load_.store(static_cast<int32_t>(busiest_), std::memory_order_relaxed);
        busiest_ = 0;
        auto ago = [&](std::chrono::steady_clock::time_point then) { return std::chrono::duration<double, std::milli>(begin - then).count(); };
        const double since = ago(looked_);
        if (since < kLook) return;
        const bool behind = made_ * 1000.0 / kRate > since * 1.5; // the blocks come faster than the time goes
        looked_ = begin;
        made_ = 0;
        const int32_t count = gaps(stream);
        const bool gap = count > seen_.load(std::memory_order_relaxed), taking = g_taking.load(std::memory_order_relaxed);
        if (gap) {
            seen_.store(count, std::memory_order_relaxed);
            newest_ = older_ = INT64_MAX; // the song stood still, so the blocks before it say nothing now
            leads_ = 0;
            if (behind) return;
            gap_at_ = begin;
            // The buffer may not grow in a take, so these gaps do not say that the way is bad. The buffer grows after the take.
            if (taking) { owed_ = std::min(owed_ + 1, kAfterTake); return; }
            if (++bad_ >= kGiveUp) broken_.store(true, std::memory_order_relaxed);
        } else {
            if (ago(gap_at_) > kCalm) bad_ = 0;
            if (taking || owed_ == 0) return;
            owed_--;
        }
        if (way_ != kFast && way_ != kShared) return;
        const int32_t burst = std::max(1, stream->getFramesPerBurst()), old = stream->getBufferSizeInFrames(), size = old + burst;
        if (size > std::min(stream->getBufferCapacityInFrames(), std::max(kFastEnd, burst * 4))) return;
        auto now = stream->setBufferSizeInFrames(size);
        if (!now || now.value() <= old) return;
        g_bursts.store(size / burst, std::memory_order_relaxed);
        // The larger buffer takes its first filling out of the input cushion. Give it back.
        if (phase_ == Phase::Settle || phase_ == Phase::Run) gap_ += now.value() - old;
        moved_.store(true, std::memory_order_relaxed);
    }
    int32_t gaps(oboe::AudioStream *stream) {
        auto count = stream->getXRunCount();
        int32_t all = count ? count.value() : 0;
#ifndef NDEBUG
        if (g_ghosts.load() && way_ == kFast) all += static_cast<int32_t>(callbacks.load());
#endif
        return all;
    }
#ifndef NDEBUG
#endif
    /// The next frames of the phone. A box gives all of its channels here, and only the chosen one goes on, or two as left and right.
    oboe::ResultWithValue<int32_t> take(float *to, float *right, int32_t frames) {
        if (wide_.empty()) return in->read(to, frames, 0);
        const auto channels = static_cast<int32_t>(wide_.size()) / kMaxBlock;
        auto got = in->read(wide_.data(), std::min(frames, kMaxBlock), 0);
        if (got && got.value() > 0) input_to_mono(to, wide_.data(), static_cast<uint32_t>(got.value()), static_cast<uint32_t>(channels), channel_, channel_);
        if (got && got.value() > 0 && channel_ == INPUT_STEREO) input_right(right, wide_.data(), static_cast<uint32_t>(got.value()), static_cast<uint32_t>(channels));
        return got;
    }
    /// Into `block_` from the frame `at` on, and its right side into `right_`.
    int32_t read(int32_t at, int32_t frames) {
#ifndef NDEBUG
        if (way_ < g_deaf.load()) return 0;
        if (g_hold.load() > 0 && (frames = std::min(frames, available())) <= 0) return 0;
#endif
        if (stored_ > 0) {
            const int32_t n = std::min({frames, stored_, kStore - first_});
            std::memcpy(block_ + at, store_ + first_, sizeof(float) * static_cast<size_t>(n));
            std::memcpy(right_ + at, right_store_ + first_, sizeof(float) * static_cast<size_t>(n));
            first_ = (first_ + n) % kStore;
            stored_ -= n;
            used_ += n;
            return n;
        }
        auto result = take(block_ + at, right_ + at, frames);
        if (!result) { dead.store(true, std::memory_order_relaxed); return 0; }
        used_ += result.value();
        return result.value();
    }
    /// The frame of the microphone that `read` gives next.
    int64_t next() { return in->getFramesRead() - stored_; }
    /// When did the microphone hear its frame 0? The phone says it (`look`). Some phones do not, or their answer cannot be true.
    /// Then: the newest frame was heard just now. Frames come in groups and late, so the earliest answer of the last 10 to 20 s counts.
    void clock() {
        auto waiting = in->getAvailableFrames();
        const int64_t newest = in->getFramesRead() + (waiting ? std::max(0, waiting.value()) : 0);
        now_zero_ = std::min({now_zero_, now_ns() - nanos(newest), looked_zero_.exchange(INT64_MAX, std::memory_order_relaxed)});
        const int64_t guess = std::min(now_zero_, before_zero_), told = told_.load(std::memory_order_relaxed);
        const bool good = told > guess - kTooEarly && told < guess + kTooLate;
        zero_ = good ? told : guess;
        early_.store(good ? static_cast<int32_t>((guess - told) / 1'000'000) : -1, std::memory_order_relaxed);
    }
    /// A slow block of the song must not fill the input buffer of the phone: then the phone throws sound away.
    void store() {
        if (!g_taking.load(std::memory_order_relaxed)) return;
        auto waiting = in->getAvailableFrames();
        if (!waiting || waiting.value() < in->getBufferCapacityInFrames() / 4) return;
        for (int32_t left = waiting.value(); left > 0 && stored_ < kStore;) {
            const int32_t at = (first_ + stored_) % kStore;
            auto got = take(store_ + at, right_store_ + at, std::min({left, kStore - at, kStore - stored_}));
            if (!got || got.value() <= 0) return;
            stored_ += got.value();
            left -= got.value();
        }
    }
    /// True = no time for this block of the song. A take only.
    bool behind(std::chrono::steady_clock::time_point begin, int32_t frames) {
        if (phase_ != Phase::Run || !g_taking.load(std::memory_order_relaxed)) { behind_ = false; return false; }
        const int32_t normal = normal_.load(std::memory_order_relaxed);
        const int32_t extra = available() - frames - normal - late_; // `fill` throws the late frames away
        if (!behind_) {
            if (extra <= std::max(kBehind, top_ - normal + std::max(kBehind / 2, slack()))) return false; // some phones give the input in large groups
            behind_ = true;
            behind_at_ = begin;
            caught_ = 0;
            sc_add_xruns(engine_, 1);
        }
        const double ms = std::chrono::duration<double, std::milli>(begin - behind_at_).count();
        if (extra <= input_burst_) behind_ = false;
        // The blocks do not come faster any more, so the output is in time again. The song stood still for the rest: it jumps.
        // One group of the input can be here too early, and without it the voice gets a hole. So it stays, and `watch` looks again.
        else if (caught_ >= 4 * frames && ms * kRate / 1000 > caught_ * .75) { leap(extra - std::max(0, roof_ - ready()) - (top_ - normal)); behind_ = false; }
        caught_ += frames;
        return behind_;
    }
    /// No song in this block: its last sample goes down to 0. An output that ran empty is silent before that.
    void quiet(float *output, int32_t frames) {
        if (fade_ == kFade && ready() <= 0) fade_ = 0;
        for (int32_t i = 0; i < frames; i++) {
            if (fade_ > 0) fade_--;
            for (int side = 0; side < 2; side++) output[i * 2 + side] = last_[side] * static_cast<float>(fade_) / kFade;
        }
    }
    /// After a jump the song comes back from 0. What sounded before it goes down to 0 under it.
    void land(float *output, int32_t frames) {
        if (away_) { under_ = ready() > 0 ? fade_ : 0; std::copy_n(last_, 2, before_); away_ = false; }
        for (int32_t i = 0; i < frames && under_ > 0; i++) {
            under_--;
            for (int side = 0; side < 2; side++) output[i * 2 + side] += before_[side] * static_cast<float>(under_) / kFade;
        }
    }
    /// Frames that wait in the output. Under 0 = the sound chip did not wait for the app, and the app must catch up.
    int32_t ready() { return static_cast<int32_t>(std::clamp<int64_t>(out->getFramesWritten() - out->getFramesRead(), -kStore, kStore)); }
    void hear(int32_t frames) {
        sc_input_time(engine_, zero_ + nanos(from_));
        if (channel_ == INPUT_STEREO) sc_input_right(engine_, right_, static_cast<uint32_t>(frames));
        sc_hear(engine_, block_, static_cast<uint32_t>(frames));
        away_ = true;
        left_out_.fetch_add(frames, std::memory_order_relaxed);
    }
    /// The take gets `frames` of input, and the song goes on without a sound.
    void leap(int32_t frames) {
        while (frames > 0) {
            const int32_t got = read(0, std::min(frames, kMaxBlock));
            if (got <= 0) return;
            from_ = next() - got;
            hear(got);
            frames -= got;
        }
    }
    int32_t available() {
        auto result = in->getAvailableFrames();
        const int32_t all = (result ? std::max(0, result.value()) : 0) + stored_;
#ifndef NDEBUG
        if (phase_ == Phase::Run && callbacks.load() % 50 < 10) return std::max(0, all - g_hold.load());
#endif
        return all;
    }
    int32_t drop(int32_t frames) {
        int32_t dropped = 0;
        while (dropped < frames) {
            const int32_t got = read(0, std::min(frames - dropped, kMaxBlock));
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
        if (available() < frames + input_burst_ + base_) return false;
        phase_ = Phase::Settle;
        lowest_ = INT32_MAX;
        turns_ = 0;
        return true;
    }

    /// Up to `frames` of input in `block_`: sound, or silence. Returns how many.
    int32_t fill(int32_t frames) {
        if (late_ > 0 && available() >= frames + normal_.load(std::memory_order_relaxed) + late_) { // the late frames came
            drop(late_);
            late_ = 0;
        }
        if (gap_ == 0 && pad_ == 0) {
            int32_t have = 0;
            while (have < frames) {
                const int32_t got = read(have, frames - have);
                if (got <= 0) break;
                have += got;
            }
            if (have > 0) { from_ = next() - have; return have; }
            late(frames);
        }
        from_ = next();
        // `gap_` makes the cushion larger: the sound after it comes later, so this silence is not in the take.
        // `pad_` stands for sound that is lost: it is in the take, and the sound after it stays in time.
        int32_t &rest = gap_ > 0 ? gap_ : pad_;
        const int32_t n = std::min(rest, frames);
        std::memset(block_, 0, sizeof(float) * static_cast<size_t>(n));
        std::memset(right_, 0, sizeof(float) * static_cast<size_t>(n));
        if (&rest == &gap_) sc_skip_input(engine_, static_cast<uint32_t>(n));
        rest -= n;
        return n;
    }

    /// The input is empty, and `missing` frames of silence must go in.
    void late(int32_t missing) {
        const bool again = skip_ > 0; // the same moment as in the last blocks
        // The level is empty now. That says nothing about the shift, so measure again later.
        skip_ = 4;
        sc_add_xruns(engine_, 1);
        if (!again) holes_.fetch_add(1, std::memory_order_relaxed);
        if (phase_ == Phase::Settle) { gap_ = missing; return; } // the measurement comes after it
        if (!again) moments_++;
        int32_t more = 0;
        if (moments_ >= kRepeated || g_taking.load(std::memory_order_relaxed)) {
            more = std::min((missing + input_burst_ - 1) / input_burst_ * input_burst_, end_ - grown_);
            grown_ += more;
            normal_.fetch_add(more, std::memory_order_relaxed);
            top_ += more;
            if (moments_ >= kRepeated) (radio_ ? g_far : g_cushion).store(grown_, std::memory_order_relaxed);
            if (more > 0) moved_.store(true, std::memory_order_relaxed);
        }
        gap_ = more;
        pad_ = std::max(0, missing - more);
        late_ += pad_;
        late_windows_ = 0;
    }

    /// So much can the level of a window be over or under normal, and nothing is lost. The plain mixer takes 4096 frames or
    /// more at once. Some phones also give the voice in large groups. Both groups meet at another time again and again.
    int32_t slack() const { return std::max(radio_ ? kHeadset : 0, group_ == INT32_MAX ? input_burst_ : std::max(input_burst_, group_)); }
    /// How much does the microphone give at once? Two or more groups can come between two blocks, so the smallest
    /// number and the smallest difference of two numbers count.
    void measure() {
        const int64_t given = used_ + available();
        const auto came = static_cast<int32_t>(given_ > 0 ? given - given_ : 0);
        given_ = given;
        if (came <= 0) return;
        for (const int32_t size : {came, std::abs(came - came_)}) if (size >= input_burst_) group_ = std::min(group_, size);
        came_ = came;
    }

    void watch(oboe::AudioStream *stream, std::chrono::steady_clock::time_point begin, int32_t frames) {
        if (phase_ == Phase::Settle && plain_) measure();
        if (skip_ > 0) { skip_--; turns_ = 0; lowest_ = INT32_MAX; highest_ = 0; return; }
        if (turns_ == 0) { window_ = begin; heard_ = 0; most_ = INT32_MIN; }
        heard_ += frames;
        const int32_t level = available();
        lowest_ = std::min(lowest_, level);
        highest_ = std::max(highest_, level);
        most_ = std::max(most_, ready());
        if (++turns_ < (phase_ == Phase::Settle ? kSettle : kWindow)) return;
        // After a stop the app catches up: the blocks come fast and the level is high. It goes down by itself, so look longer.
        if (std::chrono::duration<double>(begin - window_).count() * kRate < heard_ * .75) return;
        const int32_t lowest = lowest_, highest = highest_;
        lowest_ = INT32_MAX;
        highest_ = 0;
        turns_ = 0;
        const int32_t xruns = gaps(stream);
        const bool taking = g_taking.load(std::memory_order_relaxed);
        if (phase_ == Phase::Settle || !taking) roof_ = most_; // the buffer grows between takes
        if (phase_ == Phase::Settle) {
            phase_ = Phase::Run;
            // Bluetooth: the first look is short, and a later group needs more. The silence comes before the first take.
            const int32_t need = radio_ ? std::min(std::max({kHeadset, slack() / 2, base_}), end_) : 0, more = std::max(0, need - lowest);
            if (more > 0) { gap_ = more; grown_ = base_ = need; }
            normal_.store(lowest + more, std::memory_order_relaxed);
            top_ = highest + more;
            late_ = 0;
            output_xruns_ = xruns;
            steady.store(true);
            return;
        }
        if (xruns > output_xruns_) sc_add_xruns(engine_, static_cast<uint32_t>(xruns - output_xruns_));
        output_xruns_ = xruns;

        // One or two late moments in a take: the cushion of them goes again.
        if (grown_ > base_ && moments_ < kRepeated && !taking) {
            const int32_t less = grown_ - base_;
            drop(less);
            grown_ = base_;
            normal_.fetch_sub(less, std::memory_order_relaxed);
            top_ -= less;
            moved_.store(true, std::memory_order_relaxed);
            return;
        }

        int32_t extra = lowest - normal_.load(std::memory_order_relaxed);
        // The output is late too: this input is not too much, it goes with the blocks that must still come.
        if (taking && extra > 0) extra = std::max(0, extra - std::max(0, roof_ - most_));
        // Input that comes in uneven groups makes only the lowest level low. Lost input makes the highest level low too.
        const int32_t lost = std::min(-extra, top_ - highest);
        if (lost > slack()) { lost_ = std::min(lost_, lost); lost_windows_++; }
        else { lost_ = INT32_MAX; lost_windows_ = 0; }
        if (late_ > 0 && extra * 2 >= late_) { // the late frames came
            drop(late_); // counted when it was missing
            late_ = 0;
        } else if (extra > slack()) {
            if (taking) leap(extra); else drop(extra);
            late_ = 0;
            sc_add_xruns(engine_, 1);
        } else if (lost_windows_ >= kDebtWindows) {
            pad_ = lost_;
            now_zero_ = before_zero_ = INT64_MAX; // the lost frames do not count, so the frames before them say nothing now
            late_ = 0;
            lost_windows_ = 0;
            lost_ = INT32_MAX;
            sc_add_xruns(engine_, 1);
        } else if (late_ > 0 && ++late_windows_ >= kDebtWindows) {
            late_ = 0;
        }
    }

    enum class Phase { Drain, Fill, Settle, Run, Listen };

    ScEngine *engine_;
    int way_ = kFast;
    bool plain_ = false; // the output is the plain mixer of Android
    bool radio_ = false; // and it is Bluetooth
    int32_t input_burst_ = 1;
    std::atomic<int32_t> normal_{0};
    std::atomic<int32_t> seen_{0}; // empty buffers of the output
    std::atomic<int32_t> holes_{0}; // moments when the input was empty
    std::atomic<bool> sound_{false}; // the microphone gave more than zeros
    std::atomic<int64_t> left_out_{0}; // frames of the song that a take left out, because the phone was too slow
    std::atomic<bool> moved_{false}, broken_{false};
    std::atomic<int32_t> kept_{0}; // input that waits in the app and not in the phone (`store`)
    std::atomic<bool> waits_{false}; // the next blocks change the round trip
    std::atomic<int64_t> sent_{0}, soon_{0}; // frames of the song that went out; the earliest time of a block minus its place
    std::atomic<double> front_{-1};         // when does the output take the frame of the song that stands beside frame 0 of the microphone? In frames of the clock
    std::atomic<int64_t> begun_{INT64_MAX}; // and when did frame 0 of the microphone come to the app (ns)
    std::atomic<int64_t> looked_zero_{INT64_MAX}; // the same, seen between two blocks (`latency`)
    double own_ = -1; // only `latency` and `own`
    std::atomic<int64_t> told_{INT64_MIN}; // the phone says: frame 0 of the microphone was heard at this time (ns). INT64_MIN = it does not say it
    std::atomic<int32_t> early_{-1}; // so many ms from the microphone to the app, says the phone. -1 = its times are not good
    std::atomic<bool> down_{false}, gone_{false}; // `soften`: the song goes to silence, and it is there
    std::atomic<int32_t> load_{0}; // the slowest block of the last window, in percent of its length
    // Only the callback uses the rest.
    Phase phase_ = Phase::Drain;
    int drained_ = 0;
    int turns_ = 0;
    int late_windows_ = 0;
    int skip_ = 0;
    int32_t lowest_ = INT32_MAX;
    std::chrono::steady_clock::time_point window_{};
    int64_t heard_ = 0;                            // frames of this window
    int32_t highest_ = 0, top_ = 0;                // the highest level of a window, and its normal value
    int64_t used_ = 0, given_ = 0;                 // all input that the app read; and that the phone gave
    int32_t group_ = INT32_MAX, came_ = 0;         // the microphone gives so much at once; what came last
    int32_t lost_ = INT32_MAX;
    int lost_windows_ = 0;
    int32_t late_ = 0;
    int32_t gap_ = 0, pad_ = 0;                    // silence that goes in next
    int32_t grown_ = 0, base_ = 0, end_ = 0;       // the input cushion grew by so much; at the start; at most
    int moments_ = 0;
    int32_t output_xruns_ = 0;
    int64_t newest_ = INT64_MAX, older_ = INT64_MAX; // `soon_` of the newest blocks and of the ones before them
    int leads_ = 0;
    int tunes_ = 0;
    double busiest_ = 0;
    int64_t made_ = 0; // frames since the last look
    int64_t played_ = 0; // frames since the last turn of the loudness
    int bad_ = 0;
    int owed_ = 0; // bursts that the buffer grows after the take
    std::chrono::steady_clock::time_point looked_{}, gap_at_{};
    int32_t most_ = INT32_MIN, roof_ = 0; // the highest level of the output in a window, and its normal value
    bool behind_ = false;
    std::chrono::steady_clock::time_point behind_at_{};
    int64_t caught_ = 0; // frames since then
    float last_[2] = {}; // the last sample of the song
    int32_t fade_ = 0;   // frames until it is silent
    int32_t rise_ = g_rise.load() ? 0 : kFade; // frames since the song began to come up
    bool away_ = false;  // the song went on without a sound
    float before_[2] = {}; // the last sample before a jump
    int32_t under_ = 0;  // frames until it is silent
    int32_t first_ = 0, stored_ = 0;
    int64_t zero_ = 0, from_ = 0; // the time of frame 0 of the microphone (ns), and the first frame in `block_`
    int64_t now_zero_ = INT64_MAX, before_zero_ = INT64_MAX; // the earliest answer of these 10 s, and of the 10 s before
    std::vector<float> wide_; // a block of all channels of a box. Empty = the microphone has one channel, as always
    int32_t channel_ = 1;
    float store_[kStore] = {}, right_store_[kStore] = {};
    float block_[kMaxBlock] = {}, right_[kMaxBlock] = {}; // the right side only with INPUT_STEREO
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
STUDIO(jboolean, touch)(JNIEnv *env, jclass, jlong handle, jbyteArray track, jint note, jfloat vel) {
    return sc_touch(engine(handle), from_java(env, track).c_str(), note, vel);
}
STUDIO(jbyteArray, poll)(JNIEnv *env, jclass, jlong handle) { return give(env, sc_poll(engine(handle))); }

/// Opens and starts the streams. Returns null, or the reason of the failure.
STUDIO(jstring, open)(JNIEnv *env, jclass, jlong handle, jboolean mic, jint way, jint device, jint channels, jint channel) {
    close_current();
    auto duplex = std::make_shared<Duplex>(engine(handle));
    const oboe::Result result = Duplex::open(duplex, mic, way, device, channels, channel);
    if (result != oboe::Result::OK) {
        duplex->close();
        return env->NewStringUTF(oboe::convertToText(result));
    }
    {
        std::lock_guard<std::mutex> hold(g_lock);
        g_duplex = duplex;
    }
    g_rise.store(false);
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
/// Ends the stream, and the song that plays goes on in the next one. `rest`: the one behind another app.
STUDIO(void, soft)(JNIEnv *, jclass, jboolean rest) {
    if (auto duplex = current()) duplex->soften();
    close_current();
    g_rise.store(true);
    g_rest.store(rest);
}
/// The Bluetooth devices that are connected, for the next `open`.
STUDIO(void, radio)(JNIEnv *env, jclass, jintArray devices) {
    const jsize count = env->GetArrayLength(devices);
    g_radio.resize(static_cast<size_t>(count));
    env->GetIntArrayRegion(devices, 0, count, g_radio.data());
}
STUDIO(void, taking)(JNIEnv *, jclass, jboolean on) {
    if (on) if (auto duplex = current()) duplex->look();
    g_taking.store(on);
}
#ifndef NDEBUG
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_set(JNIEnv *, jclass, jint deaf, jint stall, jint bursts) {
    g_deaf.store(deaf);
    g_stall.store(stall);
    g_bursts.store(bursts);
}
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_mute(JNIEnv *, jclass, jint ways) { g_mute.store(ways); }
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_end(JNIEnv *, jclass, jint ways, jint blocks) {
    g_blocks.store(blocks);
    g_ends.store(ways);
}
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_output(JNIEnv *, jclass, jint device) { g_output.store(device); }
extern "C" JNIEXPORT void JNICALL Java_com_publikhq_soundtest_Faults_late(JNIEnv *, jclass, jint hold, jboolean ghosts) {
    g_hold.store(hold);
    g_ghosts.store(ghosts);
}
#endif
STUDIO(void, close)(JNIEnv *, jclass) {
    close_current();
    g_rise.store(false);
    g_rest.store(false);
}

/// The number of callbacks of the current stream, or -1 when the stream is dead or closed.
STUDIO(jlong, health)(JNIEnv *, jclass) {
    auto duplex = current();
    if (!duplex || duplex->dead.load()) return -1;
    return duplex->callbacks.load();
}
STUDIO(jint, news)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex ? duplex->news() : 0;
}
STUDIO(jdouble, latency)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex ? duplex->latency() : 0;
}
STUDIO(jdouble, ownLatency)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex ? duplex->own() : -1;
}
STUDIO(jdouble, playLatency)(JNIEnv *, jclass) {
    auto duplex = current();
    return duplex ? duplex->play_latency() : 0;
}
STUDIO(jint, outputDevice)(JNIEnv *, jclass) {
#ifndef NDEBUG
    if (g_output.load() != 0) return g_output.load();
#endif
    auto duplex = current();
    return duplex && duplex->out ? duplex->out->getDeviceId() : 0;
}
STUDIO(jbyteArray, describe)(JNIEnv *env, jclass) {
    auto duplex = current();
    return to_java(env, duplex ? duplex->describe().c_str() : "{}");
}

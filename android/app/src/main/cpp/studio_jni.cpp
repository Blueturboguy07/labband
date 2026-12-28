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
constexpr int kLostWindows = 32; // the same if only a little is missing: many groups of the microphone can come late one after the other
constexpr double kFar = 1e15;    // frames; no place yet
constexpr int kRepeated = 3;    // from this late moment on, the input cushion grows for good
constexpr int32_t kCushionEnd = 1536; // so much can it grow (32 ms); the input has space for 4096 frames
constexpr int32_t kSafeCushion = 7200; // the same on the ways with a large input (150 ms). A moto g(10) had 813 holes, because 32 ms was not enough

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
constexpr int32_t kFade = 192;     // the song goes to silence in 4 ms: a hard edge cracks
constexpr int kAfterTake = 2;      // the buffer grows by up to this many bursts after a take with gaps

/// Bursts in the output buffer of the fast way. It only grows, and the next stream starts with it.
std::atomic<int32_t> g_bursts{2};
/// Frames that the input cushion grew, because the input came late again and again. The next stream starts with it.
std::atomic<int32_t> g_cushion{0};
/// The way of the last stream. Another way starts with small buffers.
std::atomic<int> g_way{kFast};
/// A take runs: the output buffer keeps its size, so the take keeps its place in the song.
std::atomic<bool> g_taking{false};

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
/// - the level stays more than one burst over normal: the difference is thrown away. In a take the song jumps instead;
/// - input is lost for good: silence stands for it.
/// Each of these adds 1 to the xruns.
///
/// The level alone does not prove the last two. Some phones take the song in groups of 4108 frames and give the voice in
/// groups of 4096. Then the level goes up and down by a whole group in 30 s, and nothing is lost (`look`).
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
    static oboe::Result open(const std::shared_ptr<Duplex> &self, bool mic, int way, int32_t device) {
        const bool fast = way == kFast || way == kShared;
        if (g_way.exchange(way) != way) { g_bursts.store(2); g_cushion.store(0); }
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
        if (device > 0) input.setDeviceId(device); // OpenSL ES does not know it
        result = input.openStream(self->in);
        if (result != oboe::Result::OK) return result;
        if (self->out->getSampleRate() != kRate || self->in->getSampleRate() != kRate ||
            self->out->getChannelCount() != 2 || self->in->getChannelCount() != 1 ||
            self->out->getFormat() != oboe::AudioFormat::Float || self->in->getFormat() != oboe::AudioFormat::Float) {
            return oboe::Result::ErrorInvalidFormat;
        }
        self->input_burst_ = std::max(1, self->in->getFramesPerBurst());
        self->end_ = std::clamp(self->in->getBufferCapacityInFrames() / 2 - self->input_burst_, 0, fast ? kCushionEnd : kSafeCushion);
        self->grown_ = self->base_ = std::min(g_cushion.load(), self->end_);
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

    /// 1: the round trip is not the same as at the last `latency`. 2: the output has gaps again and again, and a larger buffer does not help.
    int news() { return (moved_.load() ? 1 : 0) | (broken_.load() ? 2 : 0); }

    /// The round trip in ms. Both parts are read at the same moment, so the place inside a block cancels out.
    double latency() {
        moved_.store(waits_.load()); // then measure again a little later
        told_.store(true);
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
                const double sum = o.value() + n.value() + kept_.load(std::memory_order_relaxed) * 1000.0 / kRate;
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
                   ",\"buffer\":" + std::to_string(s.getBufferSizeInFrames()) +
                   ",\"device\":" + std::to_string(s.getDeviceId()) + "}";
        };
        return "{\"way\":" + std::to_string(way_) + ",\"output\":" + part(*out) + ",\"input\":" + (in ? part(*in) : std::string("null")) +
               ",\"inputLevel\":" + std::to_string(normal_.load()) + ",\"xruns\":" + std::to_string(seen_.load()) +
               ",\"holes\":" + std::to_string(holes_.load()) +
               ",\"leftOut\":" + std::to_string(left_out_.load() * 1000 / kRate) +
               ",\"load\":" + std::to_string(load_.load()) +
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
        if (g_in_core.test_and_set(std::memory_order_acquire)) {
            std::memset(output, 0, sizeof(float) * 2 * static_cast<size_t>(frames));
            return oboe::DataCallbackResult::Continue;
        }
        const auto begin = std::chrono::steady_clock::now();
#ifndef NDEBUG
        if (g_stall.load() > 0 && callbacks.load() % 25 == 24) std::this_thread::sleep_for(std::chrono::milliseconds(g_stall.load()));
#endif
        const bool have_input = align(frames);
        const bool silent = have_input && behind(begin, frames);
        if (silent) quiet(output, frames);
        for (int32_t done = 0; done < frames;) {
            int32_t n = std::min(frames - done, kMaxBlock);
            if (have_input) n = fill(n);
#ifndef NDEBUG
            if (have_input && way_ < g_mute.load()) std::memset(block_, 0, sizeof(float) * static_cast<size_t>(n));
#endif
            if (silent) hear(n);
            else if (!have_input) sc_process(engine_, nullptr, output + done * 2, static_cast<uint32_t>(n));
            else for (int32_t k = 0; k < n; k += kPiece) {
                sc_process(engine_, block_ + k, output + (done + k) * 2, static_cast<uint32_t>(std::min(kPiece, n - k)));
                store();
            }
            g_out.hear(output + done * 2, n * 2);
            if (have_input && g_in.hear(block_, n) > 0) sound_.store(true, std::memory_order_relaxed);
            done += n;
        }
        if (!silent && frames > 0) { land(output, frames); fade_ = kFade; std::copy_n(output + (frames - 1) * 2, 2, last_); }
        if ((played_ += frames) >= 10 * kRate) { played_ = 0; g_out.turn(); g_in.turn(); }
        if (have_input) watch(stream, begin, frames);
        if (phase_ == Phase::Listen) steady.store(true);
        tune(stream, begin, frames);
        kept_.store(stored_, std::memory_order_relaxed);
        waits_.store(gap_ > 0 || pad_ > 0 || late_ > 0, std::memory_order_relaxed);
        g_in_core.clear(std::memory_order_release);
        callbacks.fetch_add(1, std::memory_order_relaxed);
        return oboe::DataCallbackResult::Continue;
    }

    void onErrorAfterClose(oboe::AudioStream *, oboe::Result) override { dead.store(true); }

private:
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
        shift(old - now.value()); // more of the song waits before the loudspeaker
        usual_out_ += now.value() - old;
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
    int32_t read(float *to, int32_t frames) {
#ifndef NDEBUG
        if (way_ < g_deaf.load()) return 0;
        if (g_hold.load() > 0 && (frames = std::min(frames, available())) <= 0) return 0;
#endif
        if (stored_ > 0) {
            const int32_t n = std::min({frames, stored_, kStore - first_});
            std::memcpy(to, store_ + first_, sizeof(float) * static_cast<size_t>(n));
            first_ = (first_ + n) % kStore;
            stored_ -= n;
            used_ += n;
            return n;
        }
        auto result = in->read(to, frames, 0);
        if (!result) { dead.store(true, std::memory_order_relaxed); return 0; }
        used_ += result.value();
        return result.value();
    }
    /// A slow block of the song must not fill the input buffer of the phone: then the phone throws sound away.
    void store() {
        if (!g_taking.load(std::memory_order_relaxed)) return;
        auto waiting = in->getAvailableFrames();
        if (!waiting || waiting.value() < in->getBufferCapacityInFrames() / 4) return;
        for (int32_t left = waiting.value(); left > 0 && stored_ < kStore;) {
            const int32_t at = (first_ + stored_) % kStore;
            auto got = in->read(store_ + at, std::min({left, kStore - at, kStore - stored_}), 0);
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
            if (extra <= std::max(kBehind, top_ - normal + kBehind / 2)) return false; // some phones give the input in large groups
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
        sc_hear(engine_, block_, static_cast<uint32_t>(frames));
        away_ = true;
        left_out_.fetch_add(frames, std::memory_order_relaxed);
    }
    /// The take gets `frames` of input, and the song goes on without a sound.
    void leap(int32_t frames) {
        while (frames > 0) {
            const int32_t got = read(block_, std::min(frames, kMaxBlock));
            if (got <= 0) return;
            hear(got);
            shift(got);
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
        if (available() < frames + input_burst_ + base_) return false;
        phase_ = Phase::Settle;
        lowest_ = INT32_MAX;
        turns_ = 0;
        return true;
    }

    /// Up to `frames` of input in `block_`: sound, or silence. Returns how many.
    int32_t fill(int32_t frames) {
        if (late_ > 0 && available() >= frames + normal_.load(std::memory_order_relaxed) + late_) { // the late frames came
            shift(drop(late_));
            late_ = 0;
        }
        if (gap_ == 0 && pad_ == 0) {
            int32_t have = 0;
            while (have < frames) {
                const int32_t got = read(block_ + have, frames - have);
                if (got <= 0) break;
                have += got;
            }
            if (have > 0) return have;
            late(frames);
        }
        // `gap_` makes the cushion larger: the sound after it comes later, so this silence is not in the take.
        // `pad_` stands for sound that is lost: it is in the take, and the sound after it stays in time.
        int32_t &rest = gap_ > 0 ? gap_ : pad_;
        const int32_t n = std::min(rest, frames);
        std::memset(block_, 0, sizeof(float) * static_cast<size_t>(n));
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
            if (moments_ >= kRepeated) g_cushion.store(grown_, std::memory_order_relaxed);
            if (more > 0) moved_.store(true, std::memory_order_relaxed);
        }
        gap_ = more;
        pad_ = std::max(0, missing - more);
        late_ += pad_;
        shift(-pad_);
        late_windows_ = 0;
    }

    /// The app itself moved the voice against the song.
    void shift(int32_t frames) { for (Place *p : {&known_, &near_, &older_, &now_}) { p->low += frames; p->high += frames; } }

    /// Where is the voice against the song? The clock tells more than the level. Each group of the microphone came after
    /// the last callback that did not see it, and before the first callback that sees it. So the place is between two
    /// numbers, also when the groups of the microphone and of the output meet at another time than before. The group
    /// that came the earliest counts, because a late group is not a lost one.
    void look(std::chrono::steady_clock::time_point begin, int32_t frames) {
        auto at = [](std::chrono::steady_clock::time_point time) { return std::chrono::duration<double>(time.time_since_epoch()).count() * kRate; };
        const int64_t given = used_ + available();
        const double now = at(std::chrono::steady_clock::now()); // after `available`, or a group could seem too early
        if (given > given_) {
            came_.best({given - now, given - looked_in_});
            if (given_ > 0 && phase_ == Phase::Settle) group_ = std::min(group_, static_cast<int32_t>(given - given_));
        }
        if (given_ > 0 && phase_ == Phase::Settle) pause_ = std::max(pause_, now - looked_in_);
        given_ = given;
        looked_in_ = now;
        out_ = std::max(out_, written_ - at(begin));
        written_ += frames;
        if (++looks_ < kWindow) return;
        looks_ = 0;
        usual_out_ = std::max(out_, usual_out_ + (out_ - usual_out_) / 256); // slow, for a clock that is not exact
        slow_ = usual_out_ - out_;
        if (told_.exchange(false, std::memory_order_relaxed)) { known_ = {-kFar, kFar}; near_ = older_ = {}; calm_ = 0; found(); }
        const Place place{came_.low - out_, came_.high - out_};
        const bool came = came_.low > -kFar;
        came_ = {};
        out_ = -kFar;
        early_ = came ? place.low - known_.high : 0;
        // A late output or silence that must still go in: the place is not the true one.
        if (!came || slow_ > input_burst_ || late_ > 0 || gap_ > 0 || pad_ > 0) return;
        const double lack = known_.low - place.high;
        if (lack > input_burst_ / 2) {
            lack_ = std::min(lack_, lack);
            if (lacks_++ < kDebtWindows) now_.best(place); // soon after the loss, or the groups meet at another time
        } else if (lacks_ == 0 || place.low > known_.low - input_burst_ / 2) { // else it can be both
            found();
            if (++calm_ > kWindow) {
                calm_ = 1;
                known_.high = std::max(known_.low, std::min(known_.high, near_.high));
                older_ = near_;
                near_ = {};
            }
            near_.best(place);
            known_.low = std::min(known_.high, std::max(known_.low, place.low));
        }
    }
    void found() { lacks_ = 0; lack_ = kFar; now_ = {}; }
    /// Frames of the voice that never came, or 0.
    int32_t lost() {
        if (lacks_ < (lack_ > 4 * input_burst_ ? kDebtWindows : kLostWindows)) return 0;
        Place then = older_;
        then.best(near_);
        const double most = std::min({then.low - now_.low, then.high - now_.high, known_.high - now_.low});
        const auto frames = static_cast<int32_t>(std::max(lack_, most));
        found();
        return frames > input_burst_ ? frames : 0;
    }

    void watch(oboe::AudioStream *stream, std::chrono::steady_clock::time_point begin, int32_t frames) {
        look(begin, frames);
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
            normal_.store(lowest, std::memory_order_relaxed);
            top_ = highest + std::max(0, static_cast<int32_t>(std::min<double>(group_, pause_)) - input_burst_); // when the groups meet at another time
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
        // The output is in time: then only input that the clock sees too is too much.
        if (slow_ <= input_burst_) extra = std::min(extra, static_cast<int32_t>(std::max(0., early_)));
        if (const int32_t gone = lost(); gone > 0) {
            pad_ = gone;
            shift(-gone);
            sc_add_xruns(engine_, 1);
        } else if (late_ > 0 && extra * 2 >= late_) { // the late frames came
            shift(drop(late_)); // counted when it was missing
            late_ = 0;
        } else if (extra > input_burst_) {
            if (taking) leap(extra); else shift(drop(extra));
            usual_out_ = -kFar; // the output keeps its new place
            late_ = 0;
            sc_add_xruns(engine_, 1);
        } else if (late_ > 0 && ++late_windows_ >= kDebtWindows) {
            late_ = 0;
        }
    }

    /// The voice against the song, in frames: at least `low`, at most `high`. Less = a part of the voice is missing.
    struct Place {
        double low = -kFar, high = -kFar;
        void best(const Place &other) { if (other.low > low) *this = other; }
    };
    enum class Phase { Drain, Fill, Settle, Run, Listen };

    ScEngine *engine_;
    int way_ = kFast;
    int32_t input_burst_ = 1;
    std::atomic<int32_t> normal_{0};
    std::atomic<int32_t> seen_{0}; // empty buffers of the output
    std::atomic<int32_t> holes_{0}; // moments when the input was empty
    std::atomic<bool> sound_{false}; // the microphone gave more than zeros
    std::atomic<int64_t> left_out_{0}; // frames of the song that a take left out, because the phone was too slow
    std::atomic<bool> moved_{false}, broken_{false}, told_{false}; // told: the core knows the round trip of now
    std::atomic<int32_t> kept_{0}; // input that waits in the app and not in the phone (`store`)
    std::atomic<bool> waits_{false}; // the next blocks change the round trip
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
    int32_t highest_ = 0, top_ = 0;                // the highest level of a window, and what is normal
    int64_t used_ = 0, given_ = 0, written_ = 0;   // all input that the app took, that the phone gave; all output
    double looked_in_ = 0;                         // the time of the last look
    Place came_, near_, older_, now_;              // this window, the last calm windows, and since something is missing
    Place known_{-kFar, kFar};                     // since the core knows the round trip
    double out_ = -kFar, usual_out_ = -kFar;       // the place of the output on the clock
    double slow_ = 0, early_ = 0, lack_ = kFar;    // the output is late; too much input; input is missing (at least)
    int looks_ = 0, calm_ = 0, lacks_ = 0;
    int32_t group_ = INT32_MAX;                    // the microphone gives so much at once
    double pause_ = 0;                             // the longest time between two callbacks. Both: from the start
    int32_t late_ = 0;
    int32_t gap_ = 0, pad_ = 0;                    // silence that goes in next
    int32_t grown_ = 0, base_ = 0, end_ = 0;       // the input cushion grew by so much; at the start; at most
    int moments_ = 0;
    int32_t output_xruns_ = 0;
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
    bool away_ = false;  // the song went on without a sound
    float before_[2] = {}; // the last sample before a jump
    int32_t under_ = 0;  // frames until it is silent
    int32_t first_ = 0, stored_ = 0;
    float store_[kStore] = {};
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
STUDIO(jboolean, touch)(JNIEnv *env, jclass, jlong handle, jbyteArray track, jint note, jfloat vel) {
    return sc_touch(engine(handle), from_java(env, track).c_str(), note, vel);
}
STUDIO(jbyteArray, poll)(JNIEnv *env, jclass, jlong handle) { return give(env, sc_poll(engine(handle))); }

/// Opens and starts the streams. Returns null, or the reason of the failure.
STUDIO(jstring, open)(JNIEnv *env, jclass, jlong handle, jboolean mic, jint way, jint device) {
    close_current();
    auto duplex = std::make_shared<Duplex>(engine(handle));
    const oboe::Result result = Duplex::open(duplex, mic, way, device);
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
STUDIO(void, close)(JNIEnv *, jclass) { close_current(); }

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

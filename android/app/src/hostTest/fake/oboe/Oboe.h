// A phone made of numbers, with the names of Oboe. The time is `phone.now`, in frames of the output (48000 = 1 s).
//
// The output is the exclusive way of AAudio (AudioStreamInternalPlay.cpp of Android 13): the sound chip reads on, also
// when the app is late. Each write that comes too late adds 1 to the gaps, so one long stop adds one for each block
// until the app has caught up. The buffer ends one burst before the end of its space.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>

namespace oboe {
enum class Result { OK, ErrorInvalidFormat, ErrorClosed };
enum class PerformanceMode { None, LowLatency };
enum class SharingMode { Exclusive, Shared };
enum class AudioApi { Unspecified, OpenSLES, AAudio };
enum class Direction { Output, Input };
enum class AudioFormat { Float };
enum class SampleRateConversionQuality { None };
enum class Usage { Media };
enum class ContentType { Music };
enum class InputPreset { VoicePerformance, VoiceRecognition };
enum class DataCallbackResult { Continue };
template <typename T> const char *convertToText(T) { return "fake"; }
template <typename T> struct ResultWithValue {
    T v;
    bool ok = true;
    explicit operator bool() const { return ok; }
    bool operator!() const { return !ok; }
    T value() const { return v; }
};

struct Span { double from, to; };
struct Loss { double at; int64_t frames; };
/// The phone and its faults. All numbers are frames.
struct Phone {
    double now = 0;
    int32_t burst = 96, space = 6144;
    int32_t input = 0;          // the space of the microphone, or 0 = the same as `space`
    int32_t chip = 0;           // the output takes so many frames at once, or 0 = one burst. Then some blocks come at once
    int32_t group = 0;          // the microphone gives so many frames at once, or 0 = one burst
    int32_t inner = 0;          // one burst of the microphone, or 0 = the same as `burst`
    int32_t mixer = 0;          // the burst that the phone tells for the output, when it is not `burst`: way 1 has 4096 and a full buffer of 8192 (report ea4c1b6f)
    int bursts = 2;             // the output buffer starts with so many bursts
    double uneven = 0;          // the output takes each group up to so much later. Its buffer does not run empty
    bool bluetooth = false;     // the output is not the low latency one, although the app asks for it
    double told = 0;            // Bluetooth: the ms that the phone reports for the output, without a tie to the truth
    int way = 0;                // the way that the app starts with
    double shake = 0;           // each group of the microphone comes up to so much later
    double load = .2;           // the time of one block, as a part of its length
    double heavy = 0;           // the same while a take runs, or 0
    double jitter = 0;          // the callback comes up to so much later
    double drift = 0;           // the microphone runs faster (+) or slower (-), 1e-6 = one millionth
    std::vector<Span> hold;     // the microphone gives nothing in this time, then all at once
    std::vector<Loss> loss;     // the microphone throws away so many frames from this time on
    std::vector<Span> stop;     // the app gets no time to work
    bool waits = false;         // the plain mixer of Android: a late app stops the song, and the song goes on later
    int stamp = 1;              // the phone says when the microphone heard a frame: 1 = right, 0 = not at all, 2 = 3 s wrong, 3 = the time of another clock
    double way_in = 0;          // so much later a frame of the microphone comes to the app
    double wrong_out = 0, wrong_in = 0; // the phone reports so many ms too much for the output and for the microphone. Android has the time of the sound chip only now and then; without it the part after the mixer is not in the report
    InputPreset preset{};       // what the app asked the last microphone for
    int channels = 1, channel = 1; // a box with so many sockets, and the one that the person sings into (0 = into the first two, -1 = a stereo pair)
    bool unchosen = false;      // the person never chose a channel of the box: the app takes the first two together
    bool twins = false;         // a USB microphone: one voice, the same in the first two sockets
    bool adds = false;          // the app asks for one channel of a box: the phone adds the first two. If not, it takes their middle (Android 13, channels.cpp)
    bool ghosts = false;        // the exclusive way counts a gap for each block, although none is there
};
inline Phone phone;

class AudioStream;
struct FrameTimestamp { int64_t position, timestamp; };
struct AudioStreamDataCallback { virtual ~AudioStreamDataCallback() = default; virtual DataCallbackResult onAudioReady(AudioStream *, void *, int32_t) = 0; };
struct AudioStreamErrorCallback { virtual ~AudioStreamErrorCallback() = default; virtual void onErrorAfterClose(AudioStream *, Result) {} };

class AudioStream {
public:
    Direction direction{}; SharingMode sharing{}; PerformanceMode speed{};
    int32_t channels = 1, buffer = 0, gaps = 0, asked = 0;
    int64_t filled = 0; // `written` at the start
    int64_t written = 0, taken = 0; // output: written by the app. input: read by the app
    double later = 0; // so much later than planned the song plays (phone.waits)
    double begin = 0;

    int32_t getFramesPerBurst() const { if (direction == Direction::Output && phone.mixer) return phone.mixer; return direction == Direction::Input && phone.inner ? phone.inner : phone.burst; }
    int32_t getBufferSizeInFrames() const { return buffer; }
    int32_t getBufferCapacityInFrames() const { return phone.bluetooth && direction == Direction::Input ? asked : direction == Direction::Input && phone.input ? phone.input : phone.space; }
    ResultWithValue<int32_t> setBufferSizeInFrames(int32_t n) {
        if (phone.mixer) return {buffer = std::min(n, phone.space)};
        n = (n + phone.burst - 1) / phone.burst * phone.burst;
        return {buffer = std::clamp(n, phone.burst, phone.space - phone.burst)};
    }
    int64_t getFramesWritten() const { return direction == Direction::Input ? given() : written; }
    int64_t getFramesRead() const { if (direction == Direction::Input) return taken; return static_cast<int64_t>(phone.waits ? std::min<double>(written, phone.now - later) : phone.now); }
    ResultWithValue<int32_t> getXRunCount() const { return {gaps}; }
    int32_t getSampleRate() const { return 48000; }
    int32_t getChannelCount() const { return channels; }
    AudioFormat getFormat() const { return AudioFormat::Float; }
    AudioApi getAudioApi() const { return AudioApi::AAudio; }
    SharingMode getSharingMode() const { return sharing; }
    PerformanceMode getPerformanceMode() const { return phone.bluetooth && direction == Direction::Output ? PerformanceMode::None : speed; }
    int32_t getDeviceId() const { return direction == Direction::Output && phone.bluetooth ? 1 : 2; }
    Result requestStart() {
        begin = phone.now;
        written = static_cast<int64_t>(phone.now) + phone.burst;
        // The headset needs a moment before it plays, each time another one. The first frame is the first one of a group.
        if (phone.bluetooth && phone.chip) {
            written = (written + phone.chip - 1) / phone.chip * phone.chip;
            later = phone.chip * (1 + written / phone.chip % 4);
        }
        filled = written;
        return Result::OK;
    }
    void stop() {}
    void close() {}

    /// Input: all that the microphone heard until now, and what of it came out. The thrown away frames count here.
    double heard(double at) const { return (at - begin) * (1 + phone.drift * 1e-6); }
    int64_t given() const {
        double at = std::max(begin, phone.now - phone.way_in);
        for (auto &h : phone.hold) if (at >= h.from && at < h.to) at = h.from;
        const int32_t group = phone.group ? phone.group : getFramesPerBurst();
        auto count = static_cast<int64_t>(std::max(0.0, heard(at)) / group);
        while (count > 0 && at < begin + count * group / (1 + phone.drift * 1e-6) + phone.shake * std::fmod(count * .61803398875, 1.)) count--;
        return count * group;
    }
    /// The next frames that the app reads are not there: `taken` goes over them.
    bool lost(int64_t frame) const {
        for (auto &l : phone.loss) { const auto from = static_cast<int64_t>(heard(l.at)); if (frame > from && frame <= from + l.frames) return true; }
        return false;
    }
    ResultWithValue<int32_t> getAvailableFrames() {
        const int64_t have = given();
        int64_t n = std::max<int64_t>(0, have - taken);
        for (auto &l : phone.loss) { const auto from = static_cast<int64_t>(heard(l.at)); n -= std::max<int64_t>(0, std::min(have, from + l.frames) - std::max(taken, from)); }
        return {static_cast<int32_t>(n)};
    }
    /// Each sample says which one it is: 1, 2, 3 ... So a test sees each hole and each cut.
    ResultWithValue<int32_t> read(float *to, int32_t frames, int64_t) {
        const int64_t have = given();
        if (have - taken > getBufferCapacityInFrames()) { taken = have - getBufferCapacityInFrames(); gaps++; }
        int32_t n = 0;
        while (n < frames && taken < have) if (!lost(++taken)) { for (int c = 0; c < channels; c++) to[n * channels + c] = channels == 1 && phone.channels > 1 ? (socket(1) + socket(2)) * (phone.adds ? 1.f : .5f) : socket(c + 1); n++; }
        return {n};
    }
    /// The voice is only in the right socket. Two sockets together: each has a part of the number, and their middle is the number.
    float socket(int number) const {
        if (phone.channels == 1 || (phone.twins && number < 3)) return static_cast<float>(taken);
        if (phone.channel < 0) return number > 2 ? 0 : static_cast<float>(number == 1 ? taken : -taken); // the other side is the opposite
        if (phone.channel == 0) return number > 2 ? 0 : static_cast<float>(taken + (number == 1 ? 8 : -8));
        return number == phone.channel ? static_cast<float>(taken) : 0;
    }
    /// Frame `position` was heard at `timestamp` ns. The frames begin with 0.
    ResultWithValue<FrameTimestamp> getTimestamp(int) const {
        if (phone.stamp == 0) return {{0, 0}, false};
        const double at = std::max(begin, phone.now - 480);
        const auto position = static_cast<int64_t>(heard(at));
        return {{position, static_cast<int64_t>((begin + position / (1 + phone.drift * 1e-6)) / 48000 * 1e9 + (phone.stamp == 2 ? -3e9 : phone.stamp == 3 ? 86400e9 : 0))}};
    }
    ResultWithValue<double> calculateLatencyMillis() const {
        if (phone.bluetooth && direction == Direction::Output) return {phone.told};
        return {(direction == Direction::Output ? written + later - phone.now : heard(phone.now) - taken) / 48.0 + (direction == Direction::Output ? phone.wrong_out : phone.wrong_in)};
    }
};

class AudioStreamBuilder {
    AudioStream s;
public:
    AudioStreamBuilder *setDirection(Direction d) { s.direction = d; return this; }
    AudioStreamBuilder *setChannelCount(int n) { s.channels = n; return this; }
    AudioStreamBuilder *setPerformanceMode(PerformanceMode m) { s.speed = m; return this; }
    AudioStreamBuilder *setDeviceId(int32_t) { return this; }
    AudioStreamBuilder *setSharingMode(SharingMode m) { s.sharing = m; return this; }
    AudioStreamBuilder *setFormat(AudioFormat) { return this; }
    AudioStreamBuilder *setFormatConversionAllowed(bool) { return this; }
    AudioStreamBuilder *setSampleRate(int) { return this; }
    AudioStreamBuilder *setSampleRateConversionQuality(SampleRateConversionQuality) { return this; }
    AudioStreamBuilder *setAudioApi(AudioApi) { return this; }
    AudioStreamBuilder *setUsage(Usage) { return this; }
    AudioStreamBuilder *setContentType(ContentType) { return this; }
    AudioStreamBuilder *setInputPreset(InputPreset p) { phone.preset = p; return this; }
    AudioStreamBuilder *setBufferCapacityInFrames(int n) { s.asked = n; return this; }
    AudioStreamBuilder *setFramesPerDataCallback(int) { return this; }
    AudioStreamBuilder *setDataCallback(std::shared_ptr<AudioStreamDataCallback>) { return this; }
    AudioStreamBuilder *setErrorCallback(std::shared_ptr<AudioStreamErrorCallback>) { return this; }
    static bool isAAudioRecommended() { return true; }
    Result openStream(std::shared_ptr<AudioStream> &to) { to = std::make_shared<AudioStream>(s); to->buffer = phone.space - phone.burst; return Result::OK; }
};
} // namespace oboe

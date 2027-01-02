// Runs studio_jni.cpp on a computer with a fake phone (fake/oboe/Oboe.h) and records takes on phones with bad sound
// (reports 0ca9f173 and 6675adce). From the main folder:
//   T=android/app/src/hostTest; c++ -std=c++17 -O1 -I$T/fake -Inative/core/include $T/late_input.cpp -o /tmp/late_input && /tmp/late_input
// The numbers of an older version: add -DBEFORE -DSOURCE='"/path/to/the/old/studio_jni.cpp"'. Then nothing is checked. For 0.1.7 and older also -DNO_SHARED.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <climits>
#include <cstdio>
#include <cstring>
#include <functional>
#include <memory>
#include <mutex>
#include <random>
#include <string>
#include <thread>
#include <vector>

#include "oboe/Oboe.h"

namespace std::chrono {
struct phone_clock { // the time of the fake phone
    using duration = nanoseconds; using rep = duration::rep; using period = duration::period; using time_point = chrono::time_point<phone_clock>;
    static constexpr bool is_steady = true;
    static time_point now() { return time_point(duration(static_cast<rep>(oboe::phone.now / 48000 * 1e9))); }
};
}
static void sleep(double frames);
namespace std::phone_thread { template <typename T> void sleep_for(T t) { sleep(std::chrono::duration<double>(t).count() * 48000); } }
#define steady_clock phone_clock
#define this_thread phone_thread
#define private public
#ifndef SOURCE
#define SOURCE "../main/cpp/studio_jni.cpp"
#endif
#include SOURCE
#undef private
#ifdef NO_SHARED
constexpr int kShared = 3;
#endif
#ifdef BEFORE
static std::vector<int32_t> g_radio;
static std::atomic<int32_t> g_far{0};
#endif

using oboe::phone;

// ---- the core: only the part of audio.rs that records ----
struct Take { bool asked = false, on = false; int64_t skip = 0; std::vector<float> sound; std::vector<double> song; /* when each frame of the song sounds; -1 = never */ double first = 0; /* the time of the first sample, in frames */ };
static Take take;
static double place = 0; // the sound chip plays the next frame of the core at this time
static int64_t moved = 0; // sc_skip_input
static int64_t heard_at = 0; // sc_input_time, ns
static double back = 1; // after a part that nobody heard, the song comes back from 0 in 240 frames
/// Monitoring: each frame of the voice that the headphones play, and when. The core plays the same frames that a take gets.
struct Heard { double at; float voice; };
static std::vector<Heard> monitor;
static bool monitoring = false;
extern "C" {
static void hear(const float *in, uint32_t n, bool sounds) {
    if (monitoring && sounds) for (uint32_t i = 0; i < n; i++) monitor.push_back({place + i, in ? in[i] : 0});
    if (take.asked) { take.asked = false; take.on = true; }
    if (take.on) {
        take.skip += moved;
        for (uint32_t i = 0; i < n; i++) {
            take.song.push_back(sounds ? place + i : -1);
            if (take.skip > 0) { take.skip--; continue; }
            if (take.sound.empty()) take.first = heard_at * 48e-6 + i;
            take.sound.push_back(in ? in[i] : 0);
        }
    }
    moved = 0;
    heard_at = 0;
}
/// The right side comes just before the left one. The two sides must never be from another moment: here the right one is the opposite of the left one.
static std::vector<float> right;
static long pairs, split;
void sc_input_right(ScEngine *, const float *in, uint32_t n) { right.assign(in, in ? in + n : in); }
static void side(const float *in, uint32_t n) {
    if (in && !right.empty()) { pairs++; for (uint32_t i = 0; i < n; i++) if (i >= right.size() || right[i] != -in[i]) { split++; break; } }
    right.clear();
}
void sc_process(ScEngine *, const float *in, float *out, uint32_t n) {
    side(in, n);
    hear(in, n, true);
    for (uint32_t i = 0; i < n; i++) { back = std::min(1., back + 1 / 240.); out[i * 2] = out[i * 2 + 1] = static_cast<float>(.5 * back); }
    place += n;
    phone.now += (take.on && phone.heavy ? phone.heavy : phone.load) * n;
}
void sc_hear(ScEngine *, const float *in, uint32_t n) { side(in, n); hear(in, n, false); back = 0; phone.now += .01 * n; }
void sc_skip_input(ScEngine *, uint32_t n) { moved += n; }
void sc_input_time(ScEngine *, int64_t ns) { heard_at = ns; }
void sc_add_xruns(ScEngine *, uint32_t) {}
ScEngine *sc_create(const char *) { return nullptr; }
char *sc_command(ScEngine *, const char *) { return nullptr; }
char *sc_poll(ScEngine *) { return nullptr; }
bool sc_touch(ScEngine *, const char *, int32_t, float) { return false; }
void sc_string_free(char *) {}
}

struct Told {
    int gaps = 0, buffer = 0, cushion = 0, holes = 0, cuts = 0, way = 0;
    double longest = 0, silence = 0, wrong = 0, trip = 0, after = 0; // ms
    double lost = 0, usual = 0, song = 0, end = 0; // ms of the voice that the take does not have; the usual place of the voice; percent of the song that sounds; how far the voice is beside the song at the end (+ = too early)
    double clock = 1e9; // so many ms is the time of the first sample wrong
    double edge = 0; // the hardest step that the app makes. The song is .5 all the time
};

static std::mt19937 dice;
static float speaker[8192], sounded = 0, edge = 0;

/// The output has space for the next block at this time.
static double due(const oboe::AudioStream &o) {
    double room = o.written + o.later - o.buffer;
    if (phone.chip) {
        const double turn = std::ceil((room + phone.burst) / phone.chip) - 1;
        room = turn * phone.chip + phone.uneven * std::fmod(turn * .7548776662, 1.);
    }
    if (phone.bluetooth && o.written + phone.burst - o.filled <= o.buffer) room = 0; // the empty buffer fills at once
    return room;
}
/// One block of the output, like the callback loop of AAudio.
static void block(Duplex &d) {
    oboe::AudioStream &o = *d.out;
    const double room = due(o);
    phone.now = std::max(phone.now, room) + phone.jitter * std::uniform_real_distribution<>(0, 1)(dice);
    for (auto &s : phone.stop) if (phone.now >= s.from && phone.now < s.to) phone.now = s.to;
    if (phone.waits && phone.now > o.written + o.later) { o.later = phone.now - o.written; o.gaps++; }
    place = o.written + o.later;
    d.onAudioReady(&o, speaker, phone.burst);
    // The output ran empty before this block came. If the song sounds again after such a hole, the app cannot change the step.
    if (phone.now > o.written + o.later - 1) sounded = place > o.written + o.later ? speaker[0] : 0;
    for (int32_t i = 0; i < phone.burst * 2; i += 2) { if (speaker[i] < .5f) edge = std::max(edge, std::abs(speaker[i] - sounded)); sounded = speaker[i]; }
    if ((!phone.waits && phone.now > o.written) || (phone.ghosts && o.sharing == oboe::SharingMode::Exclusive)) o.gaps++;
    o.written += phone.burst;
}

/// With this one the time goes on while the app looks at its delay (`latency`), and the blocks come. Without it the time stands still.
static Duplex *awake = nullptr;
static void sleep(double frames) {
    if (!awake) return;
    const double end = phone.now + frames;
    while (due(*awake->out) < end && phone.now < end) block(*awake);
    phone.now = std::max(phone.now, end);
}

/// Opens the sound, waits until `at` seconds, records `takes` takes of `seconds` with a pause of 3 s, and does what Studio.kt does.
/// The numbers belong to the last take.
static Told record(double at, double seconds, int takes) {
    g_bursts = phone.bursts;
    g_taking = false;
#ifndef NO_SHARED
    g_far = g_cushion = 0;
#endif
    take = {};
    moved = 0;
    int way = phone.way;
    double told = 0, looked = 0; // the delay that the core knows
    std::shared_ptr<Duplex> d;
    auto open = [&] {
        d = std::make_shared<Duplex>(nullptr);
#ifdef BEFORE
        Duplex::open(d, true, way, 0);
#else
        Duplex::open(d, true, way, 0, phone.unchosen || phone.channel == 1 ? std::min(phone.channels, 2) : phone.channels, phone.unchosen ? 0 : phone.channel); // like Studio.kt
#endif
        while (!d->steady) block(*d);
        told = d->latency();
    };
    auto trip = [&] { return (d->out->written + d->out->later - phone.now + d->in->heard(phone.now) - d->in->taken
#ifndef BEFORE
        + d->stored_
#endif
        ) / 48; };
    auto care = [&] {
#ifndef NO_SHARED
        const int news = d->news();
        if (news & 2 && way != kSafe) { way = kShared; open(); }
        else if (news & 1) told = d->latency();
#endif
    };
    auto until = [&](double end, bool taking) {
        while (phone.now < end * 48000) {
            block(*d);
            if (!taking && phone.now - looked > 24000) { looked = phone.now; care(); }
        }
    };
    open();
    for (; takes > 1; takes--, at += seconds + 3) {
        until(at, false);
        care();
        g_taking = true;
        until(at + seconds, true);
        g_taking = false;
    }
    until(at, false);
    care();
    g_taking = true;
    take.skip = static_cast<int64_t>(told * 48 + .5);
    take.asked = true;
    edge = 0;
#ifndef BEFORE
    d->look(); // Native.taking
#endif
    until(at + seconds, true);
    const auto microphone = d->in;
    Told r;
    r.way = way;
    r.trip = trip();
    r.edge = edge;
    r.gaps = d->out->gaps;
    take.on = false;
    g_taking = false;
    until(at + seconds + 3, false);
    r.after = trip();
    r.buffer = d->out->buffer;
    r.cushion = d->normal_;

    int hole = 0;
    double last = 0, first = 0;
    std::vector<double> off;
    for (size_t k = 0; k <= take.sound.size(); k++) {
        const double s = k < take.sound.size() ? take.sound[k] : 0;
        if (k < take.sound.size() && s == 0) { hole++; continue; }
        if (hole) { r.holes++; r.longest = std::max(r.longest, hole / 48.0); r.silence += hole / 48.0; hole = 0; }
        if (k == take.sound.size()) break;
        if (last && s != last + 1) { r.cuts++; r.lost += (s - last - 1) / 48; }
        if (!last) first = s;
        last = s;
        // The singer heard this place of the song at `song[k]`. What the microphone heard then must be here.
        if (take.song[k] >= 0) off.push_back(std::abs(r.end = (s - 1 - microphone->heard(take.song[k])) / 48));
    }
    if (!off.empty()) {
        r.song = 100. * off.size() / take.sound.size();
        std::sort(off.begin(), off.end());
        r.wrong = off.back();
        r.usual = off[off.size() / 2];
    }
    if (!take.sound.empty() && take.sound[0] > 0) r.clock = (take.first - microphone->begin - (take.sound[0] - 1) / (1 + phone.drift * 1e-6)) / 48;
    r.lost += std::max(0., seconds * 1000 - told - (last - first) / 48); // the end of the voice that never came
    return r;
}

static int bad = 0;
static void check(bool good, const char *what) {
#ifndef BEFORE
    if (!good) { printf("   WRONG: %s\n", what); bad++; }
#else
    (void) good, (void) what;
#endif
}

static Told phone_with(const char *name, double at, double seconds, const std::function<void()> &fault, int takes = 1) {
    phone = {};
    phone.jitter = 20;
    dice.seed(1);
    fault();
    const Told r = record(at, seconds, takes);
    printf("%-46s | %5d | %5.1f | %5d | %7.1f | %8.1f | %4d | %7.1f | %6.1f | %6.1f | %d\n", name, r.gaps, r.buffer / 48.0, r.holes, r.longest, r.silence, r.cuts, r.wrong, r.trip, r.after, r.way);
    if (phone.heavy) printf("%46s |  %.0f ms of the voice are lost, the voice is %.1f ms beside the song, %.0f %% of the song sounds\n", "", r.lost, r.usual, r.song);
    return r;
}
/// What the person hears of the own voice from second `from` to `to`: holes, jumps, and how late it is (ms, without the way through the air).
struct Ears { int holes = 0, jumps = 0; double longest = 0, first = 0, last = 0, least = 1e9, most = -1e9; };
static Ears ears(double from, double to, const oboe::AudioStream &in) {
    Ears e;
    int hole = 0;
    double before = 0, next = 0;
    for (auto &h : monitor) {
        if (h.at < from * 48000 || h.at >= to * 48000) continue;
        if (next && std::abs(h.at - next) > .5) hole += static_cast<int>(h.at - next); // the output stood still
        next = h.at + 1;
        if (h.voice == 0) { hole++; continue; }
        if (hole) { e.holes++; e.longest = std::max(e.longest, hole / 48.); }
        if (before && std::abs(h.voice - before - 1) > 1) e.jumps++; // after 6 minutes a float does not know each number any more
        before = h.voice;
        hole = 0;
        const double late = (h.at - in.begin - (h.voice - 1) / (1 + phone.drift * 1e-6)) / 48;
        if (e.first == 0) e.first = late;
        e.last = late; e.least = std::min(e.least, late); e.most = std::max(e.most, late);
    }
    return e;
}
static std::vector<oboe::Span> each(double from, double to, double every, double length) {
    std::vector<oboe::Span> all;
    for (double t = from; t < to; t += every) all.push_back({t * 48000, t * 48000 + length});
    return all;
}
/// Stops only while a take runs: takes of `seconds` from 3 s on, with a pause of 3 s.
static std::vector<oboe::Span> in_takes(int takes, double seconds, double every, double length) {
    std::vector<oboe::Span> all;
    for (int k = 0; k < takes; k++) for (auto &s : each(3 + k * (seconds + 3), 3 + k * (seconds + 3) + seconds, every, length)) all.push_back(s);
    return all;
}

/// The plain way of Android (way 1) on a phone that takes `chip` frames of the song at once and gives `group` frames of the voice at once.
static void plain(int chip, int group) {
    phone.way = kSafe; phone.burst = 960; phone.space = chip * 2; phone.input = 16384; phone.chip = chip; phone.group = group; phone.load = .24;
}

/// Bluetooth on the fast way: Android gives the plain mixer, which takes `chip` frames at once.
static void headset(int chip, int group, double uneven) {
    phone.bluetooth = true; phone.waits = true; phone.burst = 960; phone.inner = 96; phone.space = 4800; phone.input = 4096;
    phone.chip = chip; phone.group = group; phone.uneven = uneven * 48; phone.bursts = chip > 1920 ? 4 : 2; phone.load = .24;
}
/// Ten takes, and the user typed a delay of 430 ms before the first one. How far apart are their places, in ms?
/// `fresh`: each take gets a new stream. The report of the phone jumps, the true delay of the headset stays.
static double apart(bool fresh) {
    g_bursts = phone.bursts; g_far = g_cushion = 0; g_taking = false; take = {}; moved = 0;
    std::shared_ptr<Duplex> d;
    double told = 0, first = 0, low = 1e9, high = -1e9;
    // The rule of the core (`measured` in control.rs) for Bluetooth, and what it was.
#ifndef BEFORE
    auto ask = [&] { awake = d.get(); d->latency(); awake = nullptr; told = d->own(); };
#else
    auto ask = [&] { awake = d.get(); told = d->latency(); awake = nullptr; };
#endif
    auto until = [&](double end) { while (phone.now < end) block(*d); };
    for (int k = 0; k < 10; k++) {
        phone.told = (const double[]) {150, 800, 0, 400, 150, 0, 800, 400, 0, 150}[k];
        if (k == 0 || fresh) {
            phone.now += 777 * k;
            d = std::make_shared<Duplex>(nullptr);
            Duplex::open(d, true, phone.way, 0);
            while (!d->steady) block(*d);
            ask();
        }
        for (int i = 0; i < 6; i++) { until(phone.now + 24000); if (d->news() & 1) ask(); }
        if (k == 0) first = told;
        take = {};
        take.skip = static_cast<int64_t>(std::max(0., 430 + told - first) * 48);
        take.asked = g_taking = true;
        until(phone.now + 4 * 48000);
        take.on = g_taking = false;
        std::vector<double> off;
        for (size_t i = 0; i < take.sound.size(); i++) if (take.sound[i] && take.song[i] >= 0) off.push_back((take.sound[i] - 1 - d->in->heard(take.song[i])) / 48);
        std::sort(off.begin(), off.end());
        low = std::min(low, off[off.size() / 2]);
        high = std::max(high, off[off.size() / 2]);
    }
    return high - low;
}

static int holes = 0; // of the takes in `fixed`
/// Latency Fix, then ten takes on the plain way: the worst place of a take in ms, + = too early. `said`: what the report of the phone has too much at each time.
/// `fresh`: each take gets a new stream. `at` = so many seconds after the stream opened the test begins.
static double fixed(bool fresh, double at, const std::function<void(int, double)> &said) {
    g_bursts = phone.bursts; g_far = g_cushion = 0; g_taking = false; take = {}; moved = 0;
    std::shared_ptr<Duplex> d;
    double told = 0, then = 0, test = 0, opened = 0, worst = 0; holes = 0;
    int k = 0;
    // The rule of the core (`measured` in control.rs) for the plain way, and what it was.
#ifndef BEFORE
    auto ask = [&] { awake = d.get(); d->latency(); awake = nullptr; told = d->own(); };
#else
    auto ask = [&] { awake = d.get(); told = d->latency(); awake = nullptr; };
#endif
    auto until = [&](double end) { while (phone.now < end) { said(k, (phone.now - opened) / 48000); block(*d); } };
    auto open = [&] {
        opened = phone.now += 777 * k;
        said(k, 0);
        d = std::make_shared<Duplex>(nullptr);
        Duplex::open(d, true, phone.way, 0);
        while (!d->steady) block(*d);
        ask();
    };
    // Where the voice is without any correction: this is what the test of LabBand hears.
    auto off = [&] {
        std::vector<double> all;
        for (size_t i = 0; i < take.sound.size(); i++) if (take.sound[i] && take.song[i] >= 0) all.push_back((take.sound[i] - 1 - d->in->heard(take.song[i])) / 48);
        std::sort(all.begin(), all.end());
        return all[all.size() / 2];
    };
    auto sing = [&](double skip) {
        if (d->news() & 1) ask(); // Studio.care
        take = {};
        take.skip = static_cast<int64_t>(std::max(0., skip + told) * 48);
        take.asked = g_taking = true;
        until(phone.now + 4 * 48000);
        take.on = g_taking = false;
        return off();
    };
    open();
    until(opened + at * 48000);
    if (d->news() & 1) ask();
    then = told;
    test = -sing(-told); // nothing left out
    for (k = 1; k <= 10; k++) {
        if (fresh) open();
        for (int i = 0; i < 6; i++) { until(phone.now + 24000); if (d->news() & 1) ask(); }
        const double place = sing(test - then);
        if (std::abs(place) > std::abs(worst)) worst = place;
        holes += d->holes_;
    }
    return worst;
}

int main() {
    g_radio = {1}; // the number of the headphones in Oboe.h
    printf("%-46s |  gaps | buff. | holes | longest | silence  | cuts | off by  | delay  | later  | way\n", "ms; the take: 10 s");
    const Told good = phone_with("a good phone", 3, 10, [] {});
    check(good.holes == 0 && good.cuts == 0 && good.wrong < 1.5, "a good phone has a good take");
    check(good.trip < 11, "a good phone keeps its low delay");

    Told r = phone_with("late input: 6 blocks, 2 times in 1 s", 3, 10, [] { phone.hold = each(1, 16, .5, 6 * 96); });
    check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the take is whole and in time");
    r = phone_with("the same, but it starts in the take", 3, 10, [] { phone.hold = each(4, 16, .5, 6 * 96); });
    check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the take is whole and in time");
    r = phone_with("late input: 6 blocks, all the time", 3, 10, [] { phone.hold = each(1, 16, 7 * 96 / 48000.0, 6 * 96); });
    check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the take is whole and in time");
    r = phone_with("late input: only once, in the take", 3, 10, [] { phone.hold = each(5, 6, 9, 6 * 96); });
    check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the take is whole and in time");
    check(std::abs(r.after - good.after) < 2.1, "one late moment does not change the delay for ever");
    r = phone_with("late input: 80 ms, 2 times in 1 s", 3, 10, [] { phone.hold = each(1, 16, .5, 80 * 48); });
    check(r.wrong < 3.5, "too late for each cushion: the take has holes, but it stays in time");

    r = phone_with("microphone 0.01 % slower, 60 s", 3, 60, [] { phone.drift = -100; });
    check(r.holes <= 4 && r.wrong < 5, "the take stays in time");
    r = phone_with("microphone 0.01 % faster, 60 s", 3, 60, [] { phone.drift = 100; });
    check(r.holes == 0 && r.wrong < 5, "the take stays in time");
    check(r.edge < .01, "the song jumps without a crack");

    r = phone_with("the app stops once for 2 s before the take", 5, 10, [] { phone.stop = each(1, 2, 9, 96000); });
    check(r.buffer <= 5 * 96 && r.way == kFast, "one long stop is not a reason for a large buffer");
    check(r.holes == 0 && r.wrong < 1.5, "the take is whole and in time");
    r = phone_with("the app stops for 8 ms, 4 times in 1 s", 5, 10, [] { phone.stop = each(1, 18, .25, 8 * 48); });
    check(r.gaps < 12 && r.way == kFast && r.holes == 0 && r.wrong < 1.5, "a slow phone gets a larger buffer and stays on the fast way");
    r = phone_with("the app stops for 60 ms, 1 time in 1 s", 5, 10, [] { phone.stop = each(1, 18, 1, 60 * 48); });
    check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the song has gaps, but the take is whole and in time");
    r = phone_with("a gap for each block, a buffer does not help", 5, 10, [] { phone.ghosts = true; });
    check(r.way == kShared && r.gaps == 0, "the app leaves the exclusive way before the take");
    check(r.trip < 11 && r.holes == 0 && r.wrong < 1.5, "and the delay is low again");

    // In a take the buffer keeps its size, so gaps in a take say nothing about the way. The phone would keep the slow way for good.
    r = phone_with("stops of 5 ms, 4 in 1 s, only in takes", 3, 10, [] { phone.stop = in_takes(4, 10, .25, 5 * 48); }, 4);
    check(r.way == kFast && r.trip < 20, "the phone stays on the fast way");
    check(r.buffer > 2 * 96 && r.gaps < 90, "the buffer grows between the takes, so the last take has no gaps");
    check(r.holes == 0 && r.wrong < 1.5, "the take is whole and in time");
    r = phone_with("a stop of 5 ms, 1 in 1 s, only in takes", 3, 25, [] { phone.stop = in_takes(3, 25, 1, 5 * 48); }, 3);
    check(r.way == kFast && r.holes == 0 && r.wrong < 1.5, "the phone stays on the fast way");
    r = phone_with("3 s of heavy load in one take", 3, 10, [] { phone.stop = each(5, 8, .1, 12 * 48); }, 2);
    check(r.way == kFast && r.holes == 0 && r.wrong < 1.5, "the phone stays on the fast way");

    // The microphone gives 20 ms at once. The jump of the song took one such group too much, and the voice had 3 holes.
    r = phone_with("the app stops for 60 ms, microphone 960", 3, 20, [] { phone.jitter = 40; phone.waits = true; phone.group = 960; phone.stop = each(1.5, 50, 3, 60 * 48); }, 2);
    check(r.holes == 0 && r.cuts == 0, "the voice is whole");

    // Report 91a5b6bd: the phone needs three times as long as it has, for the whole take of 60 s.
    for (int way = 0; way < 4; way++) for (double load : {1.3, 3.}) {
        char name[80];
        std::snprintf(name, sizeof name, "load %.0f %%, 60 s, %s, blocks of %d", load * 100, way & 1 ? "the song waits" : "the song goes on", way & 2 ? 960 : 96);
        r = phone_with(name, 3, 60, [&] { phone.waits = way & 1; if (way & 2) phone.burst = 960; phone.heavy = load; });
        check(r.holes == 0 && r.cuts == 0 && r.lost < 60, "the voice is whole");
        check(r.usual < 25, "the voice is at its place in the song");
        check(r.song > 20, "a part of the song still sounds");
        check(r.edge < .01, "the song goes down to silence and jumps without a crack");
    }

    // Report 1defe3a3 (moto g(10), 0.1.8): the plain mixer takes 4096 frames at once, so 4 or 5 blocks come at once. 813 holes.
    for (double shake : {0., 10., 20., 40., 60., 90.}) for (int group : {960, 1920, 4096}) {
        char name[80];
        std::snprintf(name, sizeof name, "moto g(10), microphone %d, %.0f ms uneven", group, shake);
        r = phone_with(name, 20, 60, [&] { phone.way = kSafe; phone.burst = 960; phone.space = 9152; phone.input = 16384; phone.chip = 4096; phone.group = group; phone.shake = shake * 48; phone.load = .34; }, 2);
        check(r.holes == 0 && r.cuts == 0 && r.wrong < 1.5, "the second take is whole and in time"); // the app may learn the phone in the first one
    }

    // Report 5d550c9b (vivo 1901, 0.1.14): the groups of the output and of the microphone beat against each other, so the
    // input level goes up and down in 30 s. The app took that for lost input, and the voice had holes.
    for (int chip : {4108, 4096}) for (int group : {960, 1920, 4096, 4108}) for (double shake : {0., 20., 40., 60., 90., 120., 160.}) for (int takes : {1, 2}) {
        char name[80];
        std::snprintf(name, sizeof name, "output %d, mic %d, %.0f ms uneven, take %d", chip, group, shake, takes);
        r = phone_with(name, 3, 60, [&] { plain(chip, group); phone.shake = shake * 48; }, takes);
        check(r.holes == 0 && r.cuts == 0, "the voice is whole");
        check(r.wrong < 1.5, "the voice is in time");
        check(r.song == 100, "the whole song sounds");
    }
    // The microphone really loses sound: silence must stand for it, or the voice is too early from there on.
    for (int chip : {4108, 4096}) for (int group : {960, 1920, 4096}) for (int loss : {1920, 4096, 9600, 24000}) {
        char name[80];
        std::snprintf(name, sizeof name, "output %d, mic %d, %d ms are lost", chip, group, loss / 48);
        r = phone_with(name, 3, 60, [&] { plain(chip, group); phone.loss = {{20 * 48000, loss}}; });
        printf("%46s |  at the end the voice is %.1f ms too early\n", "", r.end);
        // A loss that is not larger than one group looks like groups that meet at another time. So the voice is right to one group.
        const double one = std::max(group, 1920) / 48. + 5;
        check(std::abs(r.end) < one, "the voice is in time again");
        check(r.silence < loss / 48. + one, "not more silence than lost voice");
    }
    r = phone_with("output 4108, mic 960, 40 ms are lost every 8 s", 3, 60, [&] { plain(4108, 960); for (int at = 8; at < 60; at += 8) phone.loss.push_back({at * 48000., 1920}); });
    printf("%46s |  at the end the voice is %.1f ms too early\n", "", r.end);
    check(std::abs(r.end) < 45, "many small losses do not add up");
    // The low latency way on a slow phone: the voice comes in groups of 960, and the blocks of the song take 96. No voice is lost.
    r = phone_with("blocks of 96, mic 960, load 110 %", 3, 60, [&] { phone.way = 0; phone.burst = 96; phone.group = 960; phone.heavy = 1.1; });
    check(r.holes == 0, "a slow phone gets no false holes");
    for (int chip : {4108, 4096}) for (int group : {960, 1920, 4096}) for (double drift : {0., -100., 100.}) {
        char name[80];
        std::snprintf(name, sizeof name, "output %d, mic %d, drift %+.2f %%, 5 min", chip, group, drift / 10000);
        r = phone_with(name, 3, 300, [&] { plain(chip, group); phone.drift = drift; });
        printf("%46s |  at the end the voice is %.1f ms too early, %.1f %% of the song sounds\n", "", r.end, r.song);
        check(drift || (r.holes == 0 && r.wrong < 1.5 && r.song == 100), "the take of 5 min is whole and in time");
        check(r.holes <= 1 && r.cuts == 0 && r.wrong < 35 && r.song > 99, "the take stays in time");
    }
    // Report 26ad6eab (Xiaomi, Android 16, Bluetooth): 6016 holes on way 0, and takes that were 0 to 800 ms beside the song.
    for (int chip : {960, 1920, 3840}) for (int group : {96, 960, 1920, 4096}) for (double uneven : {0., 10., 20., 40.}) {
        if (group == 96 && uneven > 20) continue;
        char name[80];
        std::snprintf(name, sizeof name, "Bluetooth %d, mic %d, %.0f ms uneven", chip, group, uneven);
        if (group < 4096) { // no low latency microphone gives so much at once
            for (bool fresh : {true, false}) {
                phone = {};
                phone.jitter = 20;
                dice.seed(1);
                headset(chip, group, uneven);
                const double far = apart(fresh);
                printf("%-46s |  10 takes with a typed delay, %s: %.1f ms apart\n", name, fresh ? "each in a new stream" : "all in one stream", far);
                check(far < (uneven > 20 ? 12 : 10), "each take is at the same place");
            }
        }
        r = phone_with(name, 3, 60, [&] { headset(chip, group, uneven); phone.bursts = 4; }, 2);
        check(r.holes == 0 && r.cuts == 0, "the voice is whole");
        check(r.wrong - r.usual < 11, "the voice stays in time"); // the phone does not tell the true delay here
    }

    // Report 14cc5e36: the person hears the own voice with Bluetooth headphones: 20 s with the song, a take of 20 s, and again 20 s.
    // The voice must have no hole and no jump, and its delay must not grow. On the plain way too.
    puts("monitoring with Bluetooth: holes, jumps, and how late the voice is, ms");
    auto voice = [&](const char *name, int seconds, const std::function<void()> &fault) {
        phone = {};
        phone.jitter = 20;
        dice.seed(1);
        fault();
        g_bursts = phone.bursts; g_far = g_cushion = 0; g_taking = false; take = {}; moved = 0; monitor.clear();
        auto d = std::make_shared<Duplex>(nullptr);
        Duplex::open(d, true, phone.way, 0);
        monitoring = true;
        while (!d->steady) block(*d);
        const double from = phone.now / 48000 + 1;
        for (int k = 0; k < 3; k++) {
            g_taking = take.asked = k == 1;
            take.on = false;
            while (phone.now < (from + (k + 1) * seconds / 3.) * 48000) block(*d);
        }
        monitoring = false;
        const Ears e = ears(from, from + seconds, *d->in);
        printf("%-46s | %3d | %3d | %6.1f to %6.1f\n", name, e.holes, e.jumps, e.least, e.most);
        return e;
    };
    for (int way : {kFast, kSafe}) for (int chip : {960, 1920, 3840, 4096, 5760}) for (int group : {96, 480, 960, 1920, 4096}) for (double uneven : {0., 10., 20., 40.}) {
        char name[80];
        std::snprintf(name, sizeof name, "way %d, Bluetooth %d, mic %d, %.0f ms uneven", way, chip, group, uneven);
        const Ears e = voice(name, 60, [&] { headset(chip, group, uneven); phone.way = way; phone.bursts = std::max(4, chip / 960 + 1); phone.space = std::max(4800, chip * 2); if (way) phone.input = 16384; });
        check(e.holes == 0 && e.jumps == 0, "the person hears the whole voice");
        check(e.most - e.least < 1.5, "and the delay stays the same");
    }
    // The clocks of the microphone and of the headphones are not the same: the app corrects it from time to time.
    for (double drift : {0., -30., 30.}) {
        char name[80];
        std::snprintf(name, sizeof name, "Bluetooth 3840, mic 960, drift %+.3f %%, 10 min", drift / 10000);
        const Ears e = voice(name, 600, [&] { headset(3840, 960, 10); phone.drift = drift; });
        check(e.holes < 4 && e.jumps < 4 && e.most - e.least < 45, "the delay does not grow in 10 minutes");
        check(drift || (e.holes == 0 && e.jumps == 0 && e.most - e.least < 1.5), "the voice stays whole for 10 minutes");
        check(g_cushion == 0, "a cable after it does not get the cushion of Bluetooth");
    }

    // Report ea4c1b6f (TECNO CC7, Android 9, way 1): the takes were beside the song after Latency Fix.
    puts("Latency Fix on the plain way, then ten takes: the worst place in ms, + = too early");
    for (int group : {960, 4096}) for (double shake : {0., 20.}) for (double at : {0., 5.}) for (bool fresh : {true, false}) {
        const std::pair<const char *, std::function<void(int, double)>> reports[] = {
            {"the report is right", [](int, double) {}},
            {"85 ms are missing in the first 3 s", [](int, double t) { phone.wrong_out = t < 3 ? -4096 / 48. : 0; }},
            {"85 ms are missing now and then", [](int k, double) { phone.wrong_out = k % 3 == 1 ? -4096 / 48. : 0; }},
            {"the microphone jumps by 60 ms", [](int k, double) { phone.wrong_in = k % 2 ? 60 : 0; }},
            {"a hole in the test and in 3 takes", [at](int k, double t) { if (k % 3 == 0 && phone.hold.size() <= static_cast<size_t>(k / 3) && t > at + 2) phone.hold.push_back({phone.now, phone.now + 250 * 48}); }},
            {"the buffer is larger from take 5 on", [](int k, double) { phone.space = k < 5 ? 8192 : 12288; }},
        };
        for (auto &report : reports) {
            phone = {};
            phone.jitter = 20;
            dice.seed(1);
            plain(4096, group);
            phone.waits = true;
            phone.mixer = 4096;
            phone.shake = shake * 48;
            const double far = fixed(fresh, at, report.second);
            char name[120];
            std::snprintf(name, sizeof name, "mic %d, %.0f ms uneven, test after %.0f s, %s", group, shake, at, fresh ? "each take in a new stream" : "all in one stream");
            printf("%-72s | %-36s | %+7.1f\n", name, report.first, far);
            check(std::abs(far) < (group == 4096 && shake ? 12 : 10), "each take is at the click");
            check(holes > 0 || report.first[0] != 'a', "the phone made its holes");
        }
    }

    // Video Mix: the time of the first sample of a take, on the clock of the phone. The picture stands under the sound with it.
    puts("the time of the first sample, ms too late");
    auto first = [&](const char *name, double most, const std::function<void()> &fault) {
        for (int stamp = 0; stamp < 4; stamp++) {
            const char *says[] = {"the phone does not say it", "the phone says it", "the phone is 3 s wrong", "the time of another clock"};
            phone = {};
            phone.jitter = 20;
            dice.seed(1);
            fault();
            phone.stamp = stamp;
            const Told r = record(25, 5, 1);
            printf("%-46s | %-26s | %6.2f\n", name, says[stamp], r.clock);
            check(std::abs(r.clock) < (stamp == 1 ? .1 : most), "the time of the first sample is right");
        }
    };
    first("a good phone", 1, [] {});
    first("the microphone needs 15 ms to the app", 16.5, [] { phone.way_in = 720; });
    first("microphone 960", 2, [] { phone.group = 960; });
    first("microphone 0.01 % slower", 3, [] { phone.drift = -100; });
    first("microphone 0.01 % faster", 3, [] { phone.drift = 100; });
    first("late input when the take starts", 3, [] { phone.hold = each(24.9, 26, .05, 6 * 96); });
    first("a slow phone, load 300 %", 3, [] { phone.heavy = 3; });
    for (int group : {960, 4096}) for (double shake : {0., 60.}) {
        char name[80];
        std::snprintf(name, sizeof name, "output 4096, mic %d, %.0f ms uneven", group, shake);
        first(name, 10, [&] { plain(4096, group); phone.shake = shake * 48; });
    }
    for (int chip : {960, 3840}) for (int group : {96, 1920}) for (double uneven : {0., 20.}) {
        char name[80];
        std::snprintf(name, sizeof name, "Bluetooth %d, mic %d, %.0f ms uneven", chip, group, uneven);
        first(name, 10, [&] { headset(chip, group, uneven); });
    }

    // Report 50acb703: a box with more sockets. Each socket records like the only one of a phone, on good and on bad phones.
    auto same = [](const Told &a, const Told &b) {
        return a.gaps == b.gaps && a.buffer == b.buffer && a.cushion == b.cushion && a.holes == b.holes && a.cuts == b.cuts && a.way == b.way && a.longest == b.longest &&
               a.silence == b.silence && a.wrong == b.wrong && a.trip == b.trip && a.after == b.after && a.lost == b.lost && a.usual == b.usual && a.song == b.song && a.end == b.end && a.edge == b.edge;
    };
    const std::pair<const char *, std::function<void()>> phones[] = {
        {"a good phone", [] {}}, {"late input", [] { phone.hold = each(1, 40, .5, 6 * 96); }}, {"load 300 % in the take", [] { phone.heavy = 3; }}, {"output 4096, mic 4096", [] { plain(4096, 4096); }}, {"Bluetooth 1920, mic 960", [&] { headset(1920, 960, 10); }},
    };
    for (auto &bad_phone : phones) {
        const auto &fault = bad_phone.second;
        puts(bad_phone.first);
        const Told one = phone_with("  the microphone of the phone", 3, 20, fault);
        const auto length = take.sound.size();
        for (auto &box : {std::pair{2, 1}, {2, 2}, {2, 0}, {4, 3}, {8, 8}, {2, -1}, {8, -1}}) {
            const int sockets = box.first, socket = box.second;
            const std::string text = (socket > 0 ? "  socket " + std::to_string(socket) : socket ? "  stereo" : "  sockets 1 + 2") + " of " + std::to_string(sockets);
            pairs = split = 0;
            r = phone_with(text.c_str(), 3, 20, [&] { fault(); phone.channels = sockets; phone.channel = socket; });
            const float loud = *std::max_element(take.sound.begin(), take.sound.end());
            if (loud == 0) printf("%46s |  the take is silent\n", "");
            check(same(r, one) && take.sound.size() == length && loud > 100, "the take is the same as from the microphone of the phone");
            check(socket < 0 ? pairs > 1000 && split == 0 : pairs == 0, socket < 0 ? "left and right stay together" : "one voice has no right side");
        }
    }

    // Report b579976e: a USB microphone was louder than in BandLab. It gives one voice on two channels. An app that asks for one channel gets a mix of
    // the phone, and some phones add the two: 6 dB more. BandLab asks for two channels and keeps the left one.
    for (bool adds : {false, true}) {
        r = phone_with(adds ? "a USB microphone, the phone adds its channels" : "a USB microphone, the phone takes their middle", 3, 10, [&] { phone.channels = 2; phone.unchosen = phone.twins = true; phone.adds = adds; });
        const float step = take.sound[48001] - take.sound[48000]; // the microphone counts 1, 2, 3 ...
        printf("%46s |  the take has %+.1f dB\n", "", 20 * std::log10(step));
        check(step == 1, "the take is as loud as the left channel of the microphone");
    }
    // A box with a guitar in its second socket, and nobody chose a channel. Up to 0.1.28 the phone gave the middle of both. The left one alone is a silent take.
    r = phone_with("a box, the sound is only in socket 2", 3, 10, [&] { phone.channels = 2; phone.channel = 2; phone.unchosen = true; });
    check(take.sound[48001] - take.sound[48000] == .5f, "the second socket is in the take");

#ifndef BEFORE
    // Report b60a4c58: the song goes on behind a dark screen. There it has another stream without the microphone, and back in the front the old way again.
    {
        phone = {};
        g_bursts = 5; g_cushion = 192; g_way = kFast;
        std::vector<float> heard;
        double core = 0; // frames that the core gave, and nobody heard at full level or in an edge
        auto play = [&](bool mic, int way, int blocks) {
            auto d = std::make_shared<Duplex>(nullptr);
            Duplex::open(d, mic, way, 0);
            awake = nullptr;
            std::vector<float> data(960 * 2);
            auto one = [&] { const double from = place; d->onAudioReady(d->out.get(), data.data(), 960); core += place - from; for (int i = 0; i < 960; i++) heard.push_back(data[i * 2]); phone.now += 960; };
            for (int i = 0; i < blocks; i++) one();
            d->down_ = true; // `soften`, without its thread
            one();
            const double stood = place;
            one();
            check(place == stood, "the song waits at its place until the next stream");
            for (int i = 0; i < 960; i++) heard.pop_back();
            g_rise = true; g_rest = mic;
        };
        back = 1;
        g_rise = false; g_rest = false;
        play(true, kFast, 20); play(false, kSafe, 20); play(true, kFast, 20);
        float edge = 0, last = .5f, low = 1;
        for (float x : heard) { edge = std::max(edge, std::abs(x - last)); low = std::min(low, x); last = x; }
        printf("the song changes its stream two times: the largest step is %.4f, %d bursts, cushion %d\n", edge, g_bursts.load(), g_cushion.load());
        check(low == 0 && edge <= .5f / 150, "each change goes through silence, without an edge");
        check(core == heard.size(), "no part of the song is lost");
        check(g_bursts == 5 && g_cushion == 192 && g_way == kFast, "the front has the same buffers as before");
        g_rise = g_rest = false;
    }
#endif
    // Report 198e9858: the fast way was very quiet on Samsung phones. VoicePerformance has no rule for the level.
    for (int way : {kFast, kSafe, kOld, kShared}) {
        phone = {};
        auto d = std::make_shared<Duplex>(nullptr);
        Duplex::open(d, true, way, 0);
        printf("way %d: %s\n", way, phone.preset == oboe::InputPreset::VoiceRecognition ? "VoiceRecognition" : "another preset");
        check(phone.preset == oboe::InputPreset::VoiceRecognition, "each way hears the voice with the level that Android asks for");
    }
    return bad ? 1 : 0;
}

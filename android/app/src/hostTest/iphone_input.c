// Runs the audio callback of the iPhone (StudioIO.c) on a computer, with a pretend box for microphones and guitars, and reads what the
// core gets from each socket (report 50acb703: only the first socket recorded). From the main folder:
//   T=android/app/src/hostTest; cc -std=gnu11 -O1 -g -fsanitize=address,undefined -I$T/fake-ios -Inative/core/include -Iios/App/App/Studio $T/iphone_input.c -lm -o /tmp/iphone_input && /tmp/iphone_input
// An older version, without a choice: add -DBEFORE -DSOURCE='"/path/to/the/old/StudioIO.c"' and -I of its StudioIO.h.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef SOURCE
#define SOURCE "../../../../ios/App/App/Studio/StudioIO.c"
#endif
#include SOURCE

// ---- the box ----
static struct { UInt32 sockets; bool refuses; bool broken; bool loud; int alive; int64_t frame; } box;
struct FakeUnit { AudioStreamBasicDescription heard; AURenderCallbackStruct call; bool ready, runs; };
/// Socket 0, 1, 2 ... gives 100, 200, 300 ..., and a small saw on it, so a test sees a missing frame.
static float voice(int64_t frame, UInt32 socket) { return box.loud ? (frame % 2 ? -1.f : 1.f) : socket < box.sockets ? 100.f * (socket + 1) + frame % 64 / 64.f : 0; }

AudioComponent AudioComponentFindNext(AudioComponent a, const AudioComponentDescription *d) { (void)a; return d; }
OSStatus AudioComponentInstanceNew(AudioComponent a, AudioUnit *unit) { (void)a; *unit = calloc(1, sizeof **unit); box.alive++; return noErr; }
OSStatus AudioComponentInstanceDispose(AudioUnit unit) { free(unit); box.alive--; return noErr; }
OSStatus AudioUnitSetProperty(AudioUnit unit, AudioUnitPropertyID what, AudioUnitScope scope, AudioUnitElement bus, const void *data, UInt32 size) {
    (void)size;
    if (what == kAudioUnitProperty_SetRenderCallback) unit->call = *(const AURenderCallbackStruct *)data;
    if (what == kAudioUnitProperty_StreamFormat && scope == kAudioUnitScope_Output && bus == 1) {
        unit->heard = *(const AudioStreamBasicDescription *)data;
        if (box.refuses && unit->heard.mChannelsPerFrame > 1) return kAudioUnitErr_FormatNotSupported;
    }
    return noErr;
}
OSStatus AudioUnitInitialize(AudioUnit unit) { unit->ready = true; return noErr; }
OSStatus AudioUnitUninitialize(AudioUnit unit) { unit->ready = false; return noErr; }
OSStatus AudioOutputUnitStart(AudioUnit unit) { unit->runs = unit->ready; return noErr; }
OSStatus AudioOutputUnitStop(AudioUnit unit) { unit->runs = false; return noErr; }
/// Like the RemoteIO unit: the first channels of the box, as many as the format has. A channel that the box does not have is silent.
OSStatus AudioUnitRender(AudioUnit unit, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *time, UInt32 bus, UInt32 frames, AudioBufferList *list) {
    (void)flags, (void)time;
    const UInt32 n = unit->heard.mChannelsPerFrame;
    if (box.broken) return kAudioUnitErr_NoConnection;
    if (bus != 1 || list->mNumberBuffers != 1 || list->mBuffers[0].mNumberChannels != n || list->mBuffers[0].mDataByteSize != frames * n * 4 || unit->heard.mBytesPerFrame != n * 4) return -50;
    float *to = list->mBuffers[0].mData;
    for (UInt32 i = 0; i < frames; i++) for (UInt32 c = 0; c < n; c++) to[i * n + c] = voice(box.frame + i, c);
    return noErr;
}

// ---- the core: it keeps the last block ----
static float got[MAX_FRAMES], right[MAX_FRAMES], out[MAX_FRAMES * 2 + 2];
static UInt32 got_frames, lost;
static bool silent, sides, wide;
void sc_input_right(ScEngine *e, const float *in, uint32_t n) { (void)e; sides = in != NULL; if (in) memcpy(right, in, n * sizeof(float)); }
void sc_process(ScEngine *e, const float *in, float *o, uint32_t n) { (void)e; silent = in == NULL; got_frames = n; wide = sides; sides = false; if (in) memcpy(got, in, n * sizeof(float)); for (UInt32 i = 0; i < n * 2; i++) o[i] = .5f; }
void sc_add_xruns(ScEngine *e, uint32_t n) { (void)e; lost += n; }
void sc_input_time(ScEngine *e, int64_t t) { (void)e, (void)t; }

static int bad;
static void check(bool good, const char *what) { printf("%s %s\n", good ? "ok   " : "WRONG", what); if (!good) bad++; }
static void block(StudioIO *io, UInt32 frames) {
    AudioTimeStamp time = { .mSampleTime = (double)box.frame, .mFlags = kAudioTimeStampSampleTimeValid };
    AudioBufferList list = { 1, { { 2, frames * 8, out } } };
    AudioUnitRenderActionFlags flags = 0;
    if (io->unit->runs) io->unit->call.inputProc(io->unit->call.inputProcRefCon, &flags, &time, 0, frames, &list);
    box.frame += frames;
}
/// The core got exactly this socket in the last block. 0 = the first two together.
static bool is_socket(UInt32 socket) {
    for (UInt32 i = 0; i < got_frames; i++) {
        const int64_t f = box.frame - got_frames + i;
        const float want = socket ? voice(f, socket - 1) : .5f * voice(f, 0) + .5f * voice(f, 1);
        if (fabsf(got[i] - want) > 1e-4f) return false;
    }
    return !silent && got_frames > 0;
}
/// The left side has socket 1 and the right side has socket 2, both of the same moment.
static bool is_stereo(void) {
    for (UInt32 i = 0; i < got_frames; i++) if (right[i] != voice(box.frame - got_frames + i, 1)) return false;
    return wide && is_socket(1);
}
static char core; // the test has no engine, only its address
static StudioIO *plug(UInt32 sockets, int32_t channel) {
    OSStatus error = 0;
    box.sockets = sockets;
    box.frame = 0;
#ifdef BEFORE
    (void)channel;
    StudioIO *io = studio_io_create((ScEngine *)&core, true, &error);
#else
    StudioIO *io = studio_io_create((ScEngine *)&core, true, sockets, channel, &error);
#endif
    if (io == NULL || error != noErr) { check(false, "the unit is there"); exit(1); }
    studio_io_start(io);
    return io;
}

int main(void) {
    char name[120];
    for (UInt32 sockets = 1; sockets <= 8; sockets *= 2) for (int32_t channel = 0; channel <= (int32_t)sockets; channel++) {
        StudioIO *io = plug(sockets, channel);
        for (int i = 0; i < 20; i++) block(io, 128);
        bool good = is_socket(sockets == 1 ? 1 : (UInt32)channel);
        block(io, MAX_FRAMES); // the screen locks
        good = good && is_socket(sockets == 1 ? 1 : (UInt32)channel) && studio_io_input_error(io) == noErr;
        snprintf(name, sizeof name, "%u channels, choice %d: the core gets %.1f", sockets, channel, got[0]);
        check(good, name);
        studio_io_destroy(io);
    }
#ifndef BEFORE
    // The choice changes in a take: no frame is missing, and there is no hard edge.
    StudioIO *io = plug(2, 1);
    block(io, 128);
    float last = got[127], step = 0;
    for (int32_t to = 2, i = 0; i < 6; i++, to = (to + 1) % 3) {
        studio_io_set_channel(io, to);
        block(io, 128);
        for (UInt32 k = 0; k < got_frames; k++) { step = fmaxf(step, fabsf(got[k] - last)); last = got[k]; }
        const float end = got[127];
        block(io, 128);
        for (UInt32 k = 0; k < got_frames; k++) { step = fmaxf(step, fabsf(got[k] - last)); last = got[k]; }
        snprintf(name, sizeof name, "change to %d while it runs: %.1f at the end of its block, then the whole socket", to, end);
        check(is_socket((UInt32)to) && got_frames == 128, name);
    }
    snprintf(name, sizeof name, "the largest step at a change is %.2f of 100", step);
    check(step < 2.5f, name);
    // Stereo: two sides, and back to one voice. A box with one socket stays one voice.
    studio_io_set_channel(io, -1); block(io, 128); block(io, 128);
    check(is_stereo(), "stereo: socket 1 is left and socket 2 is right");
    studio_io_set_channel(io, 1); block(io, 128); block(io, 128);
    check(is_socket(1) && !wide, "and back to mono");
    StudioIO *small = plug(1, -1); block(small, 128);
    check(is_socket(1) && !wide, "stereo on a box with one socket: mono");
    studio_io_destroy(small); box.sockets = 2; box.frame = 0;
    // A socket that the box does not have.
    studio_io_set_channel(io, 7); block(io, 128); block(io, 128);
    check(is_socket(1), "a channel that is not there: the first one");
    // A missing block stays a missing block.
    box.broken = true; lost = 0; block(io, 128);
    check(silent && lost == 1 && studio_io_input_error(io) == kAudioUnitErr_NoConnection, "a lost block is silence of the same length, and the error is there");
    box.broken = false; block(io, 128);
    check(is_socket(1) && studio_io_input_error(io) == noErr, "and the next one is good");
    studio_io_destroy(io);
    // Both sockets at full level.
    box.loud = true;
    io = plug(2, 0); block(io, 128);
    float peak = 0;
    for (UInt32 k = 0; k < got_frames; k++) peak = fmaxf(peak, fabsf(got[k]));
    check(peak == 1.f, "1 + 2 at full level does not clip");
    box.loud = false;
    studio_io_destroy(io);
    // A phone that does not give the channels still records the first one.
    box.refuses = true;
    io = plug(4, 3); block(io, 128);
    check(studio_io_channels(io) == 1 && is_socket(1), "the unit refuses 4 channels: the first one records");
    studio_io_destroy(io);
    box.refuses = false;
    io = plug(20, 8); block(io, 128);
    check(studio_io_channels(io) == 8 && is_socket(8), "a box with 20 channels gives the first 8");
    studio_io_destroy(io);
    // Report b60a4c58: behind a dark screen the song goes on in another unit. It goes down to silence here and comes up there, and nothing of it is lost.
    io = plug(1, 1); block(io, 512);
    float was = out[1022], jump = 0;
    atomic_store(&io->down, true); block(io, 512); // `studio_io_soften`, without its thread
    for (UInt32 k = 0; k < 512; k++) { jump = fmaxf(jump, fabsf(out[k * 2] - was)); was = out[k * 2]; }
    got_frames = 0; block(io, 512);
    check(was == 0 && out[0] == 0 && got_frames == 0, "the song goes to silence and stands still there");
    studio_io_destroy(io);
    io = plug(1, 1); studio_io_rise(io); block(io, 128); const float low = out[0];
    for (int b = 0; b < 2; b++) { for (UInt32 k = 0; k < 128; k++) { jump = fmaxf(jump, fabsf(out[k * 2 + 1] - was)); was = out[k * 2 + 1]; } block(io, 128); }
    snprintf(name, sizeof name, "and comes up in the next unit: the largest step is %.4f of 0.5", jump);
    check(low == 0 && was == .5f && jump < .5f / 150, name);
    studio_io_destroy(io);
#endif
    check(box.alive == 0, "no unit is left");
    puts(bad ? "iphone input: WRONG" : "iphone input ok");
    return bad ? 1 : 0;
}

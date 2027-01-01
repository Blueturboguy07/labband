/* The audio callback is C, not Swift. A Swift @convention(c) closure can obey the real-time rules only while
   the optimizer removes every retain, release and metadata call. A debug build does not remove them. C has no
   runtime that can lock or allocate behind our back, so the rule holds in each build.

   One RemoteIO unit does input and output. The output callback pulls the input of the same IO cycle, so the
   distance between the two never changes while the unit runs. AVAudioEngine or two units give no such promise. */
#include "StudioIO.h"
#include "input_channel.h"
#include <mach/mach_time.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

/* The system asks for up to 4096 frames per cycle when the screen locks. */
enum { MAX_FRAMES = 4096, SPEAKER = 0, MIC = 1, FADE = 192 };

struct StudioIO {
    AudioUnit unit;
    ScEngine *engine;
    bool input;
    UInt32 channels;         /* of the microphone in use; the core hears one, or two sides */
    int32_t heard_channel;   /* the choice of the last block; audio thread only */
    _Atomic int32_t channel; /* the choice of the person: see input_channel.h */
    double next_time; /* the sample time that the next callback must have; audio thread only */
    _Atomic uint64_t callbacks;
    _Atomic bool down, gone; /* `studio_io_soften`: the song goes to silence, and it is there */
    UInt32 rise;             /* so many frames until the song is up; audio thread only */
    _Atomic int32_t input_error;
    _Atomic int64_t input_latency; /* ns from the microphone to the block, says the session */
    mach_timebase_info_data_t ticks;
    float mic[MAX_FRAMES * INPUT_CHANNELS], right[MAX_FRAMES];
};

/* The host time in ns when the microphone heard the first frame of this cycle. The last frame came out of the microphone when the
   cycle began. The time stamp of the output can be the moment when its block will sound, and that is after now. */
static int64_t heard(const StudioIO *io, const AudioTimeStamp *time, UInt32 frames) {
    uint64_t at = mach_absolute_time();
    if (time->mFlags & kAudioTimeStampHostTimeValid && time->mHostTime != 0 && time->mHostTime < at) at = time->mHostTime;
    int64_t now = (int64_t)(at * io->ticks.numer / io->ticks.denom);
    return io->input ? now - (int64_t)frames * 1000000000 / 48000 - atomic_load_explicit(&io->input_latency, memory_order_relaxed) : now;
}

/* ci only */
static _Atomic uint64_t probe_calls;
static _Atomic double probe_last, probe_gap;
static void probe(const StudioIO *io) {
    double t = (double)mach_absolute_time() * io->ticks.numer / io->ticks.denom / 1e9, before = atomic_load(&probe_last);
    if (before > 0 && t - before > atomic_load(&probe_gap)) atomic_store(&probe_gap, t - before);
    atomic_store(&probe_last, t);
    atomic_fetch_add(&probe_calls, 1);
}
StudioProbe studio_io_probe(bool reset) {
    StudioProbe p = { atomic_load(&probe_calls), atomic_load(&probe_last), atomic_load(&probe_gap) };
    if (reset) atomic_store(&probe_gap, 0.0);
    return p;
}

/* Real-time thread: no lock, no allocation, no log. */
static OSStatus render(void *context, AudioUnitRenderActionFlags *flags, const AudioTimeStamp *time,
                       UInt32 bus, UInt32 frames, AudioBufferList *out) {
    (void)bus;
    (void)flags;
    StudioIO *io = context;
    probe(io);
    float *output = out->mBuffers[0].mData;
    if (output == NULL) return noErr;
    if (frames > MAX_FRAMES || out->mBuffers[0].mDataByteSize < frames * 2 * sizeof(float)) {
        memset(output, 0, out->mBuffers[0].mDataByteSize);
        sc_add_xruns(io->engine, 1);
        return noErr;
    }
    if (time->mFlags & kAudioTimeStampSampleTimeValid) {
        /* A jump means that the system skipped a cycle. One frame of tolerance covers rate conversion. */
        double jump = time->mSampleTime - io->next_time;
        if (io->next_time > 0 && (jump > 1.0 || jump < -1.0)) sc_add_xruns(io->engine, 1);
        io->next_time = time->mSampleTime + frames;
    }
    if (atomic_load_explicit(&io->gone, memory_order_relaxed)) {
        memset(output, 0, frames * 2 * sizeof(float));
        return noErr;
    }
    const int64_t first = heard(io, time, frames);
    const float *input = NULL;
    if (io->input) {
        AudioBufferList list = { .mNumberBuffers = 1 };
        list.mBuffers[0].mNumberChannels = io->channels;
        list.mBuffers[0].mDataByteSize = frames * io->channels * sizeof(float);
        list.mBuffers[0].mData = io->mic;
        AudioUnitRenderActionFlags pull = 0;
        OSStatus status = AudioUnitRender(io->unit, &pull, time, MIC, frames, &list);
        atomic_store_explicit(&io->input_error, status, memory_order_relaxed);
        /* A missing block becomes silence of the same length (NULL), so the take keeps its time. */
        if (status == noErr) input = list.mBuffers[0].mData;
        else sc_add_xruns(io->engine, 1);
        if (input != NULL && io->channels > 1) {
            const int32_t choice = atomic_load_explicit(&io->channel, memory_order_relaxed);
            if (choice == INPUT_STEREO) {
                input_right(io->right, input, frames, io->channels);
                sc_input_right(io->engine, io->right, frames);
            }
            input_to_mono(io->mic, input, frames, io->channels, io->heard_channel, choice);
            io->heard_channel = choice;
            input = io->mic;
        }
    }
    sc_input_time(io->engine, first);
    sc_process(io->engine, input, output, frames);
    for (UInt32 i = 0; i < frames && io->rise > 0; i++, io->rise--) for (int side = 0; side < 2; side++) output[i * 2 + side] *= 1 - (float)io->rise / FADE;
    if (atomic_load_explicit(&io->down, memory_order_relaxed)) {
        const UInt32 n = frames < FADE ? frames : FADE;
        for (UInt32 i = 1; i <= n; i++) for (int side = 0; side < 2; side++) output[(frames - i) * 2 + side] *= (float)(i - 1) / n;
        atomic_store_explicit(&io->gone, true, memory_order_relaxed);
    }
    atomic_fetch_add_explicit(&io->callbacks, 1, memory_order_relaxed);
    return noErr;
}

static AudioStreamBasicDescription float_format(UInt32 channels) {
    return (AudioStreamBasicDescription){
        .mSampleRate = 48000,
        .mFormatID = kAudioFormatLinearPCM,
        .mFormatFlags = kAudioFormatFlagsNativeFloatPacked,
        .mFramesPerPacket = 1,
        .mChannelsPerFrame = channels,
        .mBitsPerChannel = 32,
        .mBytesPerFrame = channels * 4,
        .mBytesPerPacket = channels * 4,
    };
}

static OSStatus set(StudioIO *io, AudioUnitPropertyID property, AudioUnitScope scope, AudioUnitElement element,
                    const void *data, UInt32 size) {
    return AudioUnitSetProperty(io->unit, property, scope, element, data, size);
}

static OSStatus prepare(StudioIO *io) {
    /* RemoteIO, not VoiceProcessingIO: this unit has no echo cancel, noise suppression or automatic gain. */
    AudioComponentDescription wanted = {
        .componentType = kAudioUnitType_Output,
        .componentSubType = kAudioUnitSubType_RemoteIO,
        .componentManufacturer = kAudioUnitManufacturer_Apple,
    };
    AudioComponent component = AudioComponentFindNext(NULL, &wanted);
    if (component == NULL) return kAudioUnitErr_FailedInitialization;
    UInt32 on = io->input ? 1 : 0, off = 0, most = MAX_FRAMES;
    AudioStreamBasicDescription stereo = float_format(2), heard = float_format(io->channels);
    AURenderCallbackStruct callback = { render, io };
    OSStatus e = AudioComponentInstanceNew(component, &io->unit);
    if (!e) e = set(io, kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, MIC, &on, sizeof on);
    if (!e) e = set(io, kAudioUnitProperty_MaximumFramesPerSlice, kAudioUnitScope_Global, 0, &most, sizeof most);
    /* The unit converts when the phone does not run at 48000 Hz. */
    if (!e) e = set(io, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, SPEAKER, &stereo, sizeof stereo);
    if (!e && io->input) e = set(io, kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, MIC, &heard, sizeof heard);
    if (!e && io->input) e = set(io, kAudioUnitProperty_ShouldAllocateBuffer, kAudioUnitScope_Output, MIC, &off, sizeof off);
    if (!e) e = set(io, kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, SPEAKER, &callback, sizeof callback);
    if (!e) e = AudioUnitInitialize(io->unit);
    return e;
}

static void dispose(StudioIO *io) {
    if (io->unit == NULL) return;
    AudioOutputUnitStop(io->unit); /* returns after the last callback */
    AudioUnitUninitialize(io->unit);
    AudioComponentInstanceDispose(io->unit);
    io->unit = NULL;
}

StudioIO *studio_io_create(ScEngine *engine, bool input, UInt32 channels, int32_t channel, OSStatus *error) {
    StudioIO *io = calloc(1, sizeof *io);
    if (io == NULL) { *error = kAudio_MemFullError; return NULL; }
    io->engine = engine;
    io->input = input;
    io->channels = channels < 1 ? 1 : channels > INPUT_CHANNELS ? INPUT_CHANNELS : channels;
    io->heard_channel = channel;
    atomic_init(&io->channel, channel);
    mach_timebase_info(&io->ticks);
    *error = prepare(io);
    if (*error != noErr && input && io->channels > 1) {
        /* A box that does not give all of its channels still records: the first one, like before. */
        dispose(io);
        io->channels = 1;
        *error = prepare(io);
    }
    if (*error != noErr) { studio_io_destroy(io); return NULL; }
    return io;
}

OSStatus studio_io_start(StudioIO *io) { return AudioOutputUnitStart(io->unit); }

void studio_io_rise(StudioIO *io) { io->rise = FADE; }
void studio_io_soften(StudioIO *io) {
    atomic_store_explicit(&io->down, true, memory_order_relaxed);
    /* The block with the end of the song must also reach the loudspeaker. A dead unit has no next block. */
    for (int i = 0; i < 40 && !atomic_load_explicit(&io->gone, memory_order_relaxed); i++) usleep(5000);
    usleep(30000);
}

void studio_io_destroy(StudioIO *io) {
    dispose(io);
    free(io);
}

void studio_io_set_input_latency(StudioIO *io, double seconds) { atomic_store_explicit(&io->input_latency, (int64_t)(seconds * 1e9), memory_order_relaxed); }
void studio_io_set_channel(StudioIO *io, int32_t channel) { atomic_store_explicit(&io->channel, channel, memory_order_relaxed); }
UInt32 studio_io_channels(const StudioIO *io) { return io->channels; }
uint64_t studio_io_callbacks(const StudioIO *io) { return atomic_load_explicit(&io->callbacks, memory_order_relaxed); }
OSStatus studio_io_input_error(const StudioIO *io) { return atomic_load_explicit(&io->input_error, memory_order_relaxed); }

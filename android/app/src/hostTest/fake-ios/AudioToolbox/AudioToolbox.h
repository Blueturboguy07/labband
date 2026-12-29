// An iPhone with a box for microphones and guitars, with the names of AudioToolbox. Only what StudioIO.c needs. iphone_input.c uses it.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#ifndef __clang__
#define _Nullable
#define _Nonnull
#endif
typedef uint32_t UInt32; typedef int32_t OSStatus; typedef double Float64;
typedef UInt32 AudioUnitPropertyID, AudioUnitScope, AudioUnitElement, AudioUnitRenderActionFlags;
typedef struct FakeUnit *AudioUnit; typedef const void *AudioComponent;
typedef struct { UInt32 componentType, componentSubType, componentManufacturer, componentFlags, componentFlagsMask; } AudioComponentDescription;
typedef struct { Float64 mSampleRate; UInt32 mFormatID, mFormatFlags, mBytesPerPacket, mFramesPerPacket, mBytesPerFrame, mChannelsPerFrame, mBitsPerChannel, mReserved; } AudioStreamBasicDescription;
typedef struct { UInt32 mNumberChannels, mDataByteSize; void *mData; } AudioBuffer;
typedef struct { UInt32 mNumberBuffers; AudioBuffer mBuffers[1]; } AudioBufferList;
typedef struct { Float64 mSampleTime; uint64_t mHostTime; UInt32 mFlags; } AudioTimeStamp;
typedef OSStatus (*AURenderCallback)(void *, AudioUnitRenderActionFlags *, const AudioTimeStamp *, UInt32, UInt32, AudioBufferList *);
typedef struct { AURenderCallback inputProc; void *inputProcRefCon; } AURenderCallbackStruct;
enum { noErr = 0, kAudio_MemFullError = -108, kAudioUnitErr_FailedInitialization = -10875, kAudioUnitErr_FormatNotSupported = -10868, kAudioUnitErr_NoConnection = -10876 };
enum { kAudioTimeStampSampleTimeValid = 1, kAudioTimeStampHostTimeValid = 2 };
enum { kAudioFormatLinearPCM = 1, kAudioFormatFlagsNativeFloatPacked = 9 };
enum { kAudioUnitType_Output = 1, kAudioUnitSubType_RemoteIO, kAudioUnitManufacturer_Apple };
enum { kAudioUnitScope_Global, kAudioUnitScope_Input, kAudioUnitScope_Output };
enum { kAudioUnitProperty_StreamFormat = 8, kAudioUnitProperty_MaximumFramesPerSlice = 14, kAudioUnitProperty_SetRenderCallback = 23, kAudioUnitProperty_ShouldAllocateBuffer = 51, kAudioOutputUnitProperty_EnableIO = 2003 };
AudioComponent AudioComponentFindNext(AudioComponent, const AudioComponentDescription *);
OSStatus AudioComponentInstanceNew(AudioComponent, AudioUnit *);
OSStatus AudioComponentInstanceDispose(AudioUnit);
OSStatus AudioUnitSetProperty(AudioUnit, AudioUnitPropertyID, AudioUnitScope, AudioUnitElement, const void *, UInt32);
OSStatus AudioUnitInitialize(AudioUnit);
OSStatus AudioUnitUninitialize(AudioUnit);
OSStatus AudioOutputUnitStart(AudioUnit);
OSStatus AudioOutputUnitStop(AudioUnit);
OSStatus AudioUnitRender(AudioUnit, AudioUnitRenderActionFlags *, const AudioTimeStamp *, UInt32 bus, UInt32 frames, AudioBufferList *);

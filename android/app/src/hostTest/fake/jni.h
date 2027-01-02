// Only what studio_jni.cpp needs to compile on a computer. No test calls it.
#pragma once
#include <cstdint>
using jlong = int64_t; using jint = int32_t; using jsize = int32_t; using jbyte = int8_t; using jboolean = uint8_t; using jdouble = double; using jfloat = float;
using jclass = void *; using jbyteArray = void *; using jintArray = void *; using jstring = void *;
struct JNIEnv {
    jsize GetArrayLength(jbyteArray) { return 0; }
    jbyteArray NewByteArray(jsize) { return nullptr; }
    void SetByteArrayRegion(jbyteArray, jsize, jsize, const jbyte *) {}
    void GetByteArrayRegion(jbyteArray, jsize, jsize, jbyte *) {}
    void GetIntArrayRegion(jintArray, jsize, jsize, jint *) {}
    jstring NewStringUTF(const char *) { return nullptr; }
};
#define JNIEXPORT
#define JNICALL

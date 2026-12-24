cmake_minimum_required(VERSION 3.22)
project(studio LANGUAGES CXX)

find_package(oboe REQUIRED CONFIG)

# Built by scripts/android-rust.sh. Gradle runs that script before this file.
add_library(studio_core STATIC IMPORTED)
set_target_properties(studio_core PROPERTIES
    IMPORTED_LOCATION ${CORE_DIR}/target/${RUST_TARGET_${ANDROID_ABI}}/release/libstudio_core.a)

add_library(studio SHARED studio_jni.cpp)
target_include_directories(studio PRIVATE ${CORE_DIR}/include)
target_compile_features(studio PRIVATE cxx_std_17)
target_compile_options(studio PRIVATE -Wall -Wextra -Werror)
# 16 KB memory pages.
target_link_options(studio PRIVATE -Wl,-z,max-page-size=16384 -Wl,--exclude-libs,ALL)
target_link_libraries(studio PRIVATE studio_core oboe::oboe log dl m)

cmake_minimum_required(VERSION 3.22.1)

project(appmodules LANGUAGES CXX)

# Preserve React Native's generated app-module registration library. Custom
# native sources live below inference/ so the standard include still selects
# React Native's default OnLoad.cpp.
include(${REACT_ANDROID_DIR}/cmake-utils/ReactNative-application.cmake)

add_library(
  vocalremover_inference SHARED
  inference/advanced_inference.cpp
  inference/vocalremover_inference.cpp
  inference/lyrics_inference.cpp)

add_library(sherpa_onnx_c_api SHARED IMPORTED)
set_target_properties(
  sherpa_onnx_c_api
  PROPERTIES IMPORTED_LOCATION
             "${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libsherpa-onnx-c-api.so")

add_library(onnxruntime SHARED IMPORTED)
set_target_properties(
  onnxruntime
  PROPERTIES IMPORTED_LOCATION
             "${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libonnxruntime.so")

target_compile_features(vocalremover_inference PRIVATE cxx_std_17)
target_include_directories(vocalremover_inference PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_options(vocalremover_inference PRIVATE -Wall -Wextra -Werror)
target_link_options(vocalremover_inference PRIVATE "-Wl,-z,max-page-size=16384")
target_link_libraries(
  vocalremover_inference
  PRIVATE sherpa_onnx_c_api onnxruntime android log)

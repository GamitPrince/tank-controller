# ztest application for the device certificates (S-166), built by Twister on native_sim
# with PSA keys stored in its simulated flash.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(communications_device_certs)

set(SRC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/communications/device_key.c
  ${SRC_DIR}/communications/device_certs.c
)

target_include_directories(app PRIVATE
  ${SRC_DIR}/record
  ${SRC_DIR}/measurement
  ${SRC_DIR}/communications
)

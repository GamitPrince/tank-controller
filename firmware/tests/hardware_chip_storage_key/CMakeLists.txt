# ztest application for the storage key from the chip's secret (S-174), built by
# Twister on native_sim. src/fake/ stands in for NXP's headers and the chip's
# security block; PSA crypto and the secure storage are the real ones.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(hardware_chip_storage_key)

set(SRC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src)

target_sources(app PRIVATE
  src/main.c
  src/fake_els.c
  ${SRC_DIR}/hardware/chip_storage_key.c
  ${SRC_DIR}/communications/device_key.c
)

target_include_directories(app PRIVATE
  src/fake
  ${SRC_DIR}/hardware
  ${SRC_DIR}/record
  ${SRC_DIR}/measurement
  ${SRC_DIR}/communications
)

# ztest application for the level sampler (S-175), built by Twister on native_sim
# with the levels of the signal list. The SPI side is not part of it: the test
# gives its results.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(app_level_sampler)

set(FIRMWARE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(SRC_DIR ${FIRMWARE_DIR}/src)
include(${FIRMWARE_DIR}/cmake/tank_signals.cmake)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/app/level_sampler.c
  ${SRC_DIR}/hardware/ad4111.c
  ${SRC_DIR}/measurement/loop_level.c
  ${SRC_DIR}/measurement/loop_level_config.c
)
target_include_directories(app PRIVATE
  ${SRC_DIR}/app
  ${SRC_DIR}/measurement
  ${SRC_DIR}/hardware
)
tank_generate_signal_tables(app ${CMAKE_CURRENT_BINARY_DIR}/generated)

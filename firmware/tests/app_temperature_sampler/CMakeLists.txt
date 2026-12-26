# ztest application for the temperature sampler (S-172), built by Twister on
# native_sim with the sensors of the signal list. The converters are not part of
# it: the test gives their results.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(app_temperature_sampler)

set(FIRMWARE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(SRC_DIR ${FIRMWARE_DIR}/src)
include(${FIRMWARE_DIR}/cmake/tank_signals.cmake)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/app/temperature_sampler.c
  ${SRC_DIR}/measurement/product_temperature.c
  ${SRC_DIR}/measurement/product_temperature_config.c
  ${SRC_DIR}/measurement/pt100.c
  ${SRC_DIR}/hardware/max31865.c
)
target_include_directories(app PRIVATE
  ${SRC_DIR}/app
  ${SRC_DIR}/measurement
  ${SRC_DIR}/hardware
)
tank_generate_signal_tables(app ${CMAKE_CURRENT_BINARY_DIR}/generated)
target_link_libraries(app PRIVATE m)

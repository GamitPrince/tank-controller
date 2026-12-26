# ztest application for the round over all MAX31865 converters (S-172), built by
# Twister on native_sim with six simulated converters on a simulated SPI bus.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(hardware_max31865_spi)

set(SRC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src)

target_sources(app PRIVATE
  src/main.c
  src/fake_converters.c
  ${SRC_DIR}/hardware/max31865_spi.c
  ${SRC_DIR}/hardware/max31865.c
)
target_include_directories(app PRIVATE ${SRC_DIR}/hardware)

# ztest application for reading the loops through the AD4111 (S-175), built by
# Twister on native_sim with a simulated chip on a simulated SPI bus.
cmake_minimum_required(VERSION 3.20.0)

# The chip's own binding belongs to the application.
list(APPEND DTS_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/../../app)
find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(hardware_ad4111_spi)

set(SRC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src)

target_sources(app PRIVATE
  src/main.c
  src/fake_ad4111.c
  ${SRC_DIR}/hardware/ad4111_spi.c
  ${SRC_DIR}/hardware/ad4111.c
)
target_include_directories(app PRIVATE ${SRC_DIR}/hardware)

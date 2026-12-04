# ztest application for the watchdog supervisor logic (S-123, P1-25),
# built by Twister on native_sim.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(safety_watchdog)

set(SAFETY_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src/safety)

target_sources(app PRIVATE
  src/main.c
  ${SAFETY_DIR}/watchdog.c
)

target_include_directories(app PRIVATE ${SAFETY_DIR})

# ztest application for the pin reader (S-170), built by Twister on native_sim's
# simulated GPIO with the contact tables of the signal list.
cmake_minimum_required(VERSION 3.20.0)

# The digital-inputs binding belongs to the application.
list(APPEND DTS_ROOT ${CMAKE_CURRENT_SOURCE_DIR}/../../app)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(safety_digital_inputs)

set(FIRMWARE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(SRC_DIR ${FIRMWARE_DIR}/src)
include(${FIRMWARE_DIR}/cmake/tank_signals.cmake)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/safety/digital_inputs.c
  ${SRC_DIR}/safety/level_switch.c
  ${SRC_DIR}/safety/level_switch_config.c
  ${SRC_DIR}/safety/alarm_input_config.c
  ${SRC_DIR}/measurement/equipment_status_config.c
)
target_include_directories(app PRIVATE ${SRC_DIR}/safety ${SRC_DIR}/measurement)
tank_generate_signal_tables(app ${CMAKE_CURRENT_BINARY_DIR}/generated)

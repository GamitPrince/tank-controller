# ztest application for the network service (S-159), built by Twister on
# native_sim with a fake network. net_zephyr.c and sntp_client.c, the real
# calls, are deliberately not built here: see net_zephyr.h.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(communications_net_service)

set(FIRMWARE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../..)
set(SRC_DIR ${FIRMWARE_DIR}/src)
set(GENERATED_DIR ${CMAKE_CURRENT_BINARY_DIR}/generated)
include(${FIRMWARE_DIR}/cmake/tank_signals.cmake)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/communications/net_service.c
  ${SRC_DIR}/communications/clock_sync.c
  ${SRC_DIR}/record/boot_time.c
)
tank_generate_signal_table(app ${GENERATED_DIR} tank_health_signals.h
                           gen_health_signals.py --story P1-15)
target_include_directories(app PRIVATE ${SRC_DIR}/record ${SRC_DIR}/communications
                           ${SRC_DIR}/measurement ${GENERATED_DIR})

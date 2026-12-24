# ztest application for the contact sampler (S-170), built by Twister on
# native_sim. The pins are not part of it: the test gives the samples.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(app_contact_sampler)

set(SRC_DIR ${CMAKE_CURRENT_SOURCE_DIR}/../../src)

target_sources(app PRIVATE
  src/main.c
  ${SRC_DIR}/app/contact_sampler.c
  ${SRC_DIR}/safety/level_switch.c
)
target_include_directories(app PRIVATE ${SRC_DIR}/app ${SRC_DIR}/safety)

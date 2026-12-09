# Tank-AI ESP32-S3 application (S-148).
#
# Builds the comms helper that forwards the FRDM's batches to the cloud
# (ADR-0004 decisions 3 to 7, ADR-0006). The logic components live in
# esp32/components/ and are the same files the host tests build; the thin
# ESP-IDF wrappers in them are compiled only here, behind TANK_IOT_ESPIDF.
#
# Build (ESP-IDF v6.1.1, tools on a space-free IDF_TOOLS_PATH):
#   idf.py set-target esp32s3
#   idf.py build
cmake_minimum_required(VERSION 3.16)

# esp32/components/ holds iot-glue, publisher and link_endpoint. The shared
# link library is wrapped as a component under this project's own components/.
set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/../components")

include($ENV{IDF_PATH}/tools/cmake/project.cmake)

# Turns on the ESP-IDF wrappers. The host-test build never defines this, so
# the 80% gate still measures only the standard-C logic (ADR-0006 decision 3).
idf_build_set_property(COMPILE_DEFINITIONS "TANK_IOT_ESPIDF" APPEND)

project(tank_esp32_app)

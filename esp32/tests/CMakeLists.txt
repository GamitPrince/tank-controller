# Host build of the ESP32 logic and its Unity tests (S-047, ADR-0006
# decision 3). ESP-IDF is not needed: the code under test is standard C.
# esp32/ci.sh configures this with UNITY_DIR pointing at the fetched Unity.
cmake_minimum_required(VERSION 3.20)
project(tank_esp32_host_tests C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

set(UNITY_DIR "" CACHE PATH "Unity source tree (fetched by esp32/ci.sh)")
if(NOT EXISTS "${UNITY_DIR}/src/unity.c")
  message(FATAL_ERROR "Set UNITY_DIR to a Unity checkout; esp32/ci.sh does this.")
endif()

set(ESP32_DIR ${CMAKE_CURRENT_SOURCE_DIR}/..)
# The shared link library (ADR-0004 decision 5) lives in shared/link-protocol/
# (S-056); both boards compile the same files.
set(LINK_DIR ${ESP32_DIR}/../shared/link-protocol)

set(STRICT_FLAGS -Wall -Wextra -Wpedantic -Werror)
set(COVERAGE_FLAGS --coverage -O0)

add_library(unity STATIC ${UNITY_DIR}/src/unity.c)
target_include_directories(unity PUBLIC ${UNITY_DIR}/src)

add_library(link_shared STATIC
  ${LINK_DIR}/link_frame.c
  ${LINK_DIR}/link_receiver.c
  ${LINK_DIR}/link_sender.c
)
target_include_directories(link_shared PUBLIC ${LINK_DIR})
target_compile_options(link_shared PRIVATE ${STRICT_FLAGS})

add_library(link_endpoint STATIC ${ESP32_DIR}/components/link_endpoint/link_endpoint.c)
target_include_directories(link_endpoint PUBLIC ${ESP32_DIR}/components/link_endpoint/include)
target_link_libraries(link_endpoint PUBLIC link_shared)
target_compile_options(link_endpoint PRIVATE ${STRICT_FLAGS} ${COVERAGE_FLAGS})
target_link_options(link_endpoint PUBLIC --coverage)

add_library(publisher STATIC ${ESP32_DIR}/components/publisher/publisher.c)
target_include_directories(publisher PUBLIC ${ESP32_DIR}/components/publisher/include)
target_link_libraries(publisher PUBLIC link_endpoint)
target_compile_options(publisher PRIVATE ${STRICT_FLAGS} ${COVERAGE_FLAGS})
target_link_options(publisher PUBLIC --coverage)

# IoT glue: provisioning state and failover logic (S-121, ADR-0006 decision 3).
# Thin wrappers over ESP-IDF are excluded; this library is standard C only.
add_library(iot_glue STATIC ${ESP32_DIR}/components/iot-glue/iot_glue.c)
target_include_directories(iot_glue PUBLIC ${ESP32_DIR}/components/iot-glue/include)
target_compile_options(iot_glue PRIVATE ${STRICT_FLAGS} ${COVERAGE_FLAGS})
target_link_options(iot_glue PUBLIC --coverage)

enable_testing()
foreach(name test_link_endpoint test_link_e2e test_publisher)
  add_executable(${name} ${name}.c)
  target_link_libraries(${name} PRIVATE publisher link_endpoint unity)
  target_compile_options(${name} PRIVATE ${STRICT_FLAGS})
  add_test(NAME ${name} COMMAND ${name})
endforeach()

add_executable(test_iot_glue test_iot_glue.c)
target_link_libraries(test_iot_glue PRIVATE iot_glue unity)
target_compile_options(test_iot_glue PRIVATE ${STRICT_FLAGS})
add_test(NAME test_iot_glue COMMAND test_iot_glue)

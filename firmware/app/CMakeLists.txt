# The Tank-AI FRDM-MCXN947 firmware application (S-060). Until the EE's board
# overlay and pin mapping exist it is built for native_sim only, in CI.
cmake_minimum_required(VERSION 3.20.0)

find_package(Zephyr REQUIRED HINTS $ENV{ZEPHYR_BASE})
project(tank_firmware)

set(FIRMWARE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/..)
include(${FIRMWARE_DIR}/cmake/tank_app_sources.cmake)

# The board's Ethernet drivers need our patches. Without them a board can stay
# offline after its cable is reconnected (S-168) or lose its first network
# messages after a start (S-173), so do not build such an image.
if(CONFIG_PHY_GENERIC_MII)
  file(GLOB zephyr_patches ${FIRMWARE_DIR}/patches/*.patch)
  foreach(patch ${zephyr_patches})
    execute_process(
      COMMAND git -C ${ZEPHYR_BASE} apply --check --reverse ${patch}
      RESULT_VARIABLE patch_missing
      OUTPUT_QUIET ERROR_QUIET
    )
    if(patch_missing)
      message(FATAL_ERROR "Zephyr lacks ${patch}. Run: "
        "bash firmware/scripts/apply_zephyr_patches.sh ${ZEPHYR_BASE}")
    endif()
  endforeach()
endif()

# Zephyr's own storage keys come from the public device ID, or from nothing
# secret at all: whoever copies the flash gets the device's private key (S-174).
if(CONFIG_TANK_DEVICE_KEY AND
   NOT CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_PROVIDER_CUSTOM)
  message(FATAL_ERROR "The device key would be stored without hardware "
    "protection. Set CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_PROVIDER_CUSTOM=y")
endif()

target_sources(app PRIVATE src/main.c)
tank_add_app_sources(app ${CMAKE_CURRENT_BINARY_DIR}/generated)

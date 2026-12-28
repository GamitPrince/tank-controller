# The firmware sources the application is built from (S-060), shared by the
# application in firmware/app/ and its test in firmware/tests/app_tank_app/ so
# the two cannot drift apart.
#
# Usage, after find_package(Zephyr):
#   include(${FIRMWARE_DIR}/cmake/tank_app_sources.cmake)
#   tank_add_app_sources(app ${CMAKE_CURRENT_BINARY_DIR}/generated)

include(${CMAKE_CURRENT_LIST_DIR}/tank_signals.cmake)

function(tank_add_app_sources target generated_dir)
  set(src ${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../src)
  set(link ${CMAKE_CURRENT_FUNCTION_LIST_DIR}/../../shared/link-protocol)

  target_sources(${target} PRIVATE
    ${src}/app/tank_app.c
    ${src}/app/contact_sampler.c
    ${src}/app/temperature_sampler.c
    ${src}/app/level_sampler.c
    ${src}/app/device_id.c
    ${src}/communications/uplink_service.c
    ${src}/communications/log_forwarder.c
    ${src}/communications/uplink.c
    ${src}/hardware/esp32_uart.c
    ${src}/record/record_cbor.c
    ${src}/record/record_batch.c
    ${link}/link_frame.c
    ${link}/link_sender.c
    ${src}/record/scan_service.c
    ${src}/record/scan_builder.c
    ${src}/record/scan_codec.c
    ${src}/record/flash_log.c
    ${src}/record/boot_time.c
    ${src}/safety/level_switch.c
    ${src}/safety/level_switch_config.c
    ${src}/safety/alarm_input_config.c
    ${src}/safety/watchdog.c
    ${src}/measurement/clock.c
    ${src}/measurement/health.c
    ${src}/measurement/equipment_status_config.c
    ${src}/measurement/loop_level.c
    ${src}/measurement/loop_level_config.c
    ${src}/measurement/product_temperature.c
    ${src}/measurement/product_temperature_config.c
    ${src}/measurement/pt100.c
    ${src}/hardware/ad4111.c
    ${src}/hardware/max31865.c
  )
  target_include_directories(${target} PRIVATE
    ${src}/app
    ${src}/record
    ${src}/safety
    ${src}/measurement
    ${src}/hardware
    ${src}/communications
    ${link}
  )
  tank_generate_signal_tables(${target} ${generated_dir})

  # The pins of the contacts (S-170), only on a board that describes them.
  if(CONFIG_TANK_DIGITAL_INPUTS)
    target_sources(${target} PRIVATE ${src}/safety/digital_inputs.c)
  endif()

  # The converters of the PT100s (S-172), only on a board that describes them.
  if(CONFIG_TANK_PT100_INPUTS)
    target_sources(${target} PRIVATE ${src}/hardware/max31865_spi.c)
  endif()

  # The 4-20 mA loops through the AD4111 (S-175), only where described.
  if(CONFIG_TANK_LOOP_INPUTS)
    target_sources(${target} PRIVATE ${src}/hardware/ad4111_spi.c)
  endif()

  # The Ethernet uplink's clock (S-159), only on a board that enables it.
  if(CONFIG_NETWORKING)
    target_sources(${target} PRIVATE
      ${src}/communications/net_service.c
      ${src}/communications/net_zephyr.c
      ${src}/communications/clock_sync.c
      ${src}/communications/sntp_client.c
    )
    tank_generate_signal_table(${target} ${generated_dir} tank_health_signals.h
                               gen_health_signals.py --story P1-15)
  endif()

  # The device's own key (S-163), only on a board that can store it.
  if(CONFIG_TANK_DEVICE_KEY)
    target_sources(${target} PRIVATE ${src}/communications/device_key.c)
  endif()

  # Its encryption in flash, with a key from the chip itself (S-174).
  if(CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_PROVIDER_CUSTOM)
    target_sources(${target} PRIVATE ${src}/hardware/chip_storage_key.c)
  endif()

  # The certificates that go with it (S-166).
  if(CONFIG_TANK_DEVICE_CERTS)
    target_sources(${target} PRIVATE ${src}/communications/device_certs.c)
  endif()

  # The connection to the broker (S-164).
  if(CONFIG_TANK_MQTT_UPLINK)
    target_sources(${target} PRIVATE
      ${src}/communications/mqtt_publisher.c
      ${src}/communications/mqtt_tls.c
    )
  endif()

  # pt100.c uses sqrtf(); native_sim's toolchain does not always pull libm in.
  target_link_libraries(${target} PRIVATE m)
endfunction()

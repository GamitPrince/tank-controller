# Provisioning state and failover logic (S-121) plus the ESP-IDF networking
# wrappers (S-148). iot_glue_espidf.c is empty unless TANK_IOT_ESPIDF is
# defined, so the host tests and the 80% gate are unaffected.
idf_component_register(
	SRCS "iot_glue.c"
	     "iot_glue_espidf.c"
	INCLUDE_DIRS "include"
	REQUIRES nvs_flash esp_wifi esp_event esp_netif mqtt
)

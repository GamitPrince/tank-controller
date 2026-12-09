# The ESP32 end of the FRDM link (S-047) plus its UART wrapper (S-148).
# link_uart_espidf.c is empty unless TANK_IOT_ESPIDF is defined, so the host
# tests (which list their sources themselves) are unaffected.
idf_component_register(
	SRCS "link_endpoint.c"
	     "link_uart_espidf.c"
	INCLUDE_DIRS "include"
	REQUIRES link_protocol esp_driver_uart
)

idf_component_register(
	SRCS "main.c"
	INCLUDE_DIRS "."
	REQUIRES iot-glue publisher link_endpoint nvs_flash
)

# The batch publisher (S-064): one MQTT message per batch, confirmed to the
# FRDM only after the broker's PUBACK. Standard C; no ESP-IDF wrapper here.
idf_component_register(
	SRCS "publisher.c"
	INCLUDE_DIRS "include"
	REQUIRES link_endpoint
)

#include "health.h"

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

LOG_MODULE_REGISTER(tank_health);

static uint32_t heartbeat_counter;

#ifdef CONFIG_BOARD_NATIVE_SIM
static bool led_status_stub = false;

void health_set_led_stub(bool status) {
	led_status_stub = status;
}
#endif

int health_init(void) {
	heartbeat_counter = 0;
	LOG_INF("Health module initialized");
	return 0;
}

void health_tick(void) {
	heartbeat_counter++;
}

bool health_led_status(void) {
#ifdef CONFIG_BOARD_NATIVE_SIM
	return led_status_stub;
#else
	return false;
#endif
}

uint32_t health_heartbeat(void) {
	return heartbeat_counter;
}

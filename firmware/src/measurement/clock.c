#include "clock.h"

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>

LOG_MODULE_REGISTER(tank_clock);

static uint32_t boot_id;
static bool time_known;
static int64_t boot_uptime_ms;

static int load_boot_id_from_nvs(void)
{
	return -1;
}

static int generate_and_store_boot_id(void)
{
	boot_id = (uint32_t)k_uptime_get();
	return 0;
}

int clock_init(void)
{
	boot_uptime_ms = k_uptime_get();
	time_known = false;

	if (load_boot_id_from_nvs() != 0) {
		if (generate_and_store_boot_id() != 0) {
			boot_id = (uint32_t)k_uptime_get();
		}
		LOG_INF("Generated new boot_id: 0x%08x", boot_id);
	} else {
		LOG_INF("Loaded boot_id from NVS: 0x%08x", boot_id);
	}

	return 0;
}

struct clock_now clock_now(void)
{
	int64_t now_ms = k_uptime_get();
	uint64_t elapsed = (uint64_t)(now_ms - boot_uptime_ms);

	return (struct clock_now){
	    .boot_relative_ms = elapsed,
	    .boot_id = boot_id,
	    .time_known = time_known,
	};
}

uint32_t clock_get_boot_id(void)
{
	return boot_id;
}

bool clock_is_time_known(void)
{
	return time_known;
}

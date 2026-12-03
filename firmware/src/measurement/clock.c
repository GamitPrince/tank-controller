#include "clock.h"

#include <zephyr/kernel.h>
#include <zephyr/posix/sys/time.h>
#include <zephyr/posix/time.h>
#include <zephyr/logging/log.h>

LOG_MODULE_REGISTER(tank_clock);

static uint32_t boot_id;
static bool time_known;
static struct timespec boot_time;

static int load_boot_id_from_nvs(void) {
	return -1;
}

static int generate_and_store_boot_id(void) {
	boot_id = k_uptime_get_32();
	return 0;
}

static int sntp_sync_once(void) {
	time_known = false;
	return -1;
}

int clock_init(void) {
	clock_gettime(CLOCK_REALTIME, &boot_time);
	time_known = false;

	if (load_boot_id_from_nvs() != 0) {
		if (generate_and_store_boot_id() != 0) {
			boot_id = k_uptime_get_32();
		}
		LOG_INF("Generated new boot_id: 0x%08x", boot_id);
	} else {
		LOG_INF("Loaded boot_id from NVS: 0x%08x", boot_id);
	}

	sntp_sync_once();

	return 0;
}

struct clock_now clock_now(void) {
	struct timespec now;
	clock_gettime(CLOCK_REALTIME, &now);

	uint64_t boot_ms = (uint64_t)(now.tv_sec - boot_time.tv_sec) * 1000ULL
	                   + (now.tv_nsec - boot_time.tv_nsec) / 1000000ULL;

	return (struct clock_now){
		.boot_relative_ms = boot_ms,
		.boot_id = boot_id,
		.time_known = time_known,
	};
}

uint32_t clock_get_boot_id(void) {
	return boot_id;
}

bool clock_is_time_known(void) {
	return time_known;
}

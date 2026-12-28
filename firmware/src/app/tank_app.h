/*
 * Boot the firmware application (S-060, P1-12, P1-14).
 *
 * After hardware initialisation the application sets up every Phase 1 input
 * from the signal-list tables, mounts the flash log and starts the scan
 * service (S-059), whether or not a network is up (decided 26 Nov 2026).
 * Only then, and only when a UART to the ESP32 is given, does it start the
 * uplink (S-061): the log forwarder (S-039) and the uplink (S-045) on the
 * uplink service thread (S-049). Scanning never waits for it; records stay in
 * the flash log until the ESP32 confirms them.
 *
 * With CONFIG_NETWORKING it then starts the network service (S-159), which
 * sets the clock over Ethernet. No record is sent that way yet.
 *
 * Given a sample_contact function, it also samples the contacts on a thread of
 * their own (S-170, contact_sampler.h), and given a measure_temperatures
 * function the PT100s on another one (S-172, temperature_sampler.h), and given
 * a measure_loops function the 4-20 mA loops on a third (S-175,
 * level_sampler.h). An input that is never sampled goes out as
 * unconfigured or fault: honest, never a made-up value.
 *
 * Read only: no input is driven and nothing is written to the safety chain.
 */

#ifndef TANK_APP_TANK_APP_H_
#define TANK_APP_TANK_APP_H_

#include <stdint.h>

#include <zephyr/kernel.h>

#include "boot_time.h"
#include "contact_sampler.h"
#include "esp32_uart.h"
#include "flash_log.h"
#include "level_sampler.h"
#include "log_forwarder.h"
#ifdef CONFIG_NETWORKING
#include "net_service.h"
#endif
#include "scan_builder.h"
#include "scan_service.h"
#include "temperature_sampler.h"
#include "uplink.h"
#include "uplink_service.h"

/* Room for the inputs, above the Phase 1 signal list's 2, 6 and 15. */
#define TANK_APP_MAX_LEVELS 4U
#define TANK_APP_MAX_TEMPERATURES 8U
#define TANK_APP_MAX_CONTACTS 16U
/* Scans the forwarder reads per poll: one frame's worth (S-063). */
#define TANK_APP_UPLINK_BATCH TANK_UPLINK_BATCH_MAX

struct tank_app_config {
	/* TANK_BOOT_ID_LEN random bytes, fresh for every boot (S-038). */
	const uint8_t *boot_id;
	struct tank_flash_log_config log;
	uint32_t scan_period_ms;
	/* Largest disagreement between two clock syncs before the warning. */
	uint32_t clock_agreement_limit_ms;
	/* Reads one contact's pin (S-170), or NULL: no contact is sampled. */
	tank_contact_sample_fn sample_contact;
	uint32_t contact_period_ms;
	/* Measures with the PT100 converters (S-172), or NULL: none is read. */
	tank_temperature_round_fn measure_temperatures;
	/* Measures the 4-20 mA loops (S-175), or NULL: none is read. */
	tank_loop_round_fn measure_loops;
	uint32_t loop_period_ms;
	/* The UART to the ESP32 (dormant in Phase 1, S-161), or NULL without one. */
	const struct device *esp32_uart;
	/* The ID records are sent with (device_id.h); needed with esp32_uart. */
	const char *device_id;
	struct tank_uplink_service_config uplink;
};

/* Treat the fields as private. */
struct tank_app {
	struct tank_boot_time bt;
	struct tank_flash_log log;
	struct tank_loop_level levels[TANK_APP_MAX_LEVELS];
	struct tank_product_temperature temperatures[TANK_APP_MAX_TEMPERATURES];
	/* Level switches, then alarm contacts, then equipment status. */
	struct tank_level_switch contacts[TANK_APP_MAX_CONTACTS];
	struct tank_scan_sources sources;
	/* Shared with the threads that update the inputs and the clock. */
	struct k_mutex inputs_lock;
	struct tank_scan_service scan;
	struct tank_contact_sampler sampling;
	struct tank_temperature_sampler measuring;
	struct tank_level_sampler gauging;
	struct tank_esp32_uart uart;
	struct tank_uplink up;
	struct tank_log_item batch[TANK_APP_UPLINK_BATCH];
	struct tank_log_forwarder fw;
	struct tank_uplink_service forwarding;
#ifdef CONFIG_NETWORKING
	struct tank_net_service net;
#endif
};

/*
 * Set up the inputs and the boot time, mount the flash log and start the scan
 * service, then the contact sampler when sample_contact is set, the temperature
 * sampler when measure_temperatures is set, the level sampler when
 * measure_loops is set and the uplink when esp32_uart is set. app must be
 * zeroed (a static object is) or stopped. Returns 0; -EINVAL for a NULL
 * argument or an esp32_uart without a device_id;
 * -EALREADY while app is running; -ENOSPC if the signal list has more inputs than TANK_APP_MAX_*;
 * or the error of the step that failed. Scanning keeps running when only a
 * sampler or the uplink failed.
 */
int tank_app_start(struct tank_app *app, const struct tank_app_config *cfg);

/*
 * Start sending the log through send_fn, for a path other than the ESP32's
 * (S-164). app must be running without an uplink; ctx must stay valid until
 * it stops. Returns 0, -EINVAL, or -EALREADY when an uplink is running.
 */
int tank_app_start_uplink(struct tank_app *app, tank_log_send_fn send_fn, void *ctx,
			  const struct tank_uplink_service_config *cfg);

/* Stop the uplink, the samplers and the scan service. Returns 0, or -EINVAL
 * when app is not running.
 */
int tank_app_stop(struct tank_app *app);

/*
 * Log one progress line for the scan thread and, when they are running, one
 * for each sampler and one for the uplink: how much was sampled, produced and
 * delivered (S-158, S-170, S-172, S-175). Observability only; nothing is changed.
 * Called from the application's own thread at an interval a person can read,
 * not per scan.
 */
void tank_app_log_progress(const struct tank_app *app);

/* What the application reads each scan, or NULL when app is NULL. */
const struct tank_scan_sources *tank_app_sources(const struct tank_app *app);

#endif /* TANK_APP_TANK_APP_H_ */

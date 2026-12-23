/*
 * Network service (S-159): watch the Ethernet link and address, and set the
 * clock over SNTP while there is one.
 *
 * The network is reached only through the injected tank_net_ops, so this
 * module is tested on native_sim with no network. The real ops are in
 * net_zephyr.h. Nothing here delays scanning: the service has its own thread
 * and holds the boot-time lock only to copy the result of a sync.
 *
 * Outbound only: nothing listens and nothing is accepted from the network.
 */

#ifndef TANK_COMMUNICATIONS_NET_SERVICE_H_
#define TANK_COMMUNICATIONS_NET_SERVICE_H_

#include <stdbool.h>
#include <stdint.h>

#include <zephyr/kernel.h>

#include "boot_time.h"
#include "clock_sync.h"

struct tank_net_ops {
	/* Ask for an address once at start. Returns 0 or a negative error. */
	int (*start)(void *ctx);
	bool (*link_up)(void *ctx);
	bool (*has_address)(void *ctx);
	/* Blocking query; see tank_sntp_sync_fn. */
	tank_sntp_sync_fn sync;
	/* Uptime in milliseconds, the same base the scans are stamped with. */
	uint32_t (*now_ms)(void *ctx);
};

struct tank_net_service_config {
	/* Time between clock syncs, after a success or a failure. */
	uint32_t sync_interval_ms;
	/* How often the link and address are looked at. */
	uint32_t poll_ms;
};

struct tank_net_service_stats {
	uint32_t syncs;
	uint32_t sync_errors;
	int last_error;
};

/* Treat the fields as private. */
struct tank_net_service {
	const struct tank_net_ops *ops;
	void *ctx;
	struct tank_boot_time *bt;
	struct k_mutex *lock;
	/* Synced outside the lock, then copied over bt. */
	struct tank_boot_time shadow;
	struct tank_clock_sync clock;
	struct tank_net_service_config config;
	struct tank_net_service_stats stats;
	bool reported;
	bool link;
	bool address;
	bool attempted;
	struct k_sem stop;
	struct k_thread thread;
	k_tid_t tid;
};

/*
 * bt must be initialised and, with lock and ops, outlive svc. Only this
 * service may write bt once it runs; readers take lock. Returns 0, or -EINVAL
 * for a NULL argument or a zero interval.
 */
int tank_net_service_init(struct tank_net_service *svc,
			  const struct tank_net_service_config *config, struct tank_boot_time *bt,
			  struct k_mutex *lock, const struct tank_net_ops *ops, void *ctx);

/* One look at the network, and a clock sync when one is due. */
void tank_net_service_step(struct tank_net_service *svc);

/*
 * Ask for an address and run tank_net_service_step on the service thread.
 * There is one thread, so one service. Returns 0, -EINVAL if svc was not
 * initialised, -EALREADY while running, or the error of ops->start.
 */
int tank_net_service_start(struct tank_net_service *svc);

/* Stop the thread; may wait for a query in progress. Returns 0 or -EINVAL. */
int tank_net_service_stop(struct tank_net_service *svc);

#endif /* TANK_COMMUNICATIONS_NET_SERVICE_H_ */

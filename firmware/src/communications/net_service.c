/* See net_service.h. */

#include "net_service.h"

#include <errno.h>
#include <string.h>

#include <zephyr/logging/log.h>

LOG_MODULE_REGISTER(tank_net_service);

/* A DNS lookup and an SNTP query run on this stack. */
#define SERVICE_STACK_SIZE 4096
/* Below the scan and uplink services: the network never delays either. */
#define SERVICE_PRIORITY K_PRIO_PREEMPT(12)

K_THREAD_STACK_DEFINE(net_service_stack, SERVICE_STACK_SIZE);

static atomic_t service_running = ATOMIC_INIT(0);

/*
 * The sync_fn given to clock_sync. The caller pairs the result with the uptime
 * from before the query, so the time the query took is taken off.
 */
static int timed_sync(void *ctx, uint64_t *epoch_ms_out)
{
	struct tank_net_service *svc = ctx;
	const uint32_t before_ms = svc->ops->now_ms(svc->ctx);
	uint64_t epoch_ms = 0U;
	const int rc = svc->ops->sync(svc->ctx, &epoch_ms);

	svc->attempted = true;
	if (rc != 0) {
		svc->stats.sync_errors++;
		/* Said once per new error, not at every retry. */
		if (svc->stats.last_error != rc) {
			LOG_WRN("clock sync failed (%d)", rc);
		}
		svc->stats.last_error = rc;
		return rc;
	}
	if (svc->stats.syncs == 0U || svc->stats.last_error != 0) {
		LOG_INF("clock set");
	}
	svc->stats.syncs++;
	svc->stats.last_error = 0;
	*epoch_ms_out = epoch_ms - (svc->ops->now_ms(svc->ctx) - before_ms);
	return 0;
}

int tank_net_service_init(struct tank_net_service *svc,
			  const struct tank_net_service_config *config, struct tank_boot_time *bt,
			  struct k_mutex *lock, const struct tank_net_ops *ops, void *ctx)
{
	if (svc == NULL || config == NULL || bt == NULL || lock == NULL || ops == NULL ||
	    ops->start == NULL || ops->link_up == NULL || ops->has_address == NULL ||
	    ops->sync == NULL || ops->now_ms == NULL || config->poll_ms == 0U) {
		return -EINVAL;
	}
	memset(svc, 0, sizeof(*svc));
	svc->ops = ops;
	svc->ctx = ctx;
	svc->bt = bt;
	svc->lock = lock;
	svc->config = *config;

	const struct tank_clock_sync_config clock_cfg = {.retry_interval_ms =
							     config->sync_interval_ms};

	return tank_clock_sync_init(&svc->clock, &clock_cfg, &svc->shadow, timed_sync, svc);
}

static void report_state(struct tank_net_service *svc, bool link, bool address)
{
	if (!svc->reported || link != svc->link) {
		LOG_INF("ethernet link %s", link ? "up" : "down");
	}
	if (address != svc->address) {
		LOG_INF("network address %s", address ? "obtained" : "lost");
	}
	svc->reported = true;
	svc->link = link;
	svc->address = address;
}

static void sync_clock(struct tank_net_service *svc)
{
	(void)k_mutex_lock(svc->lock, K_FOREVER);
	svc->shadow = *svc->bt;
	(void)k_mutex_unlock(svc->lock);

	svc->attempted = false;
	(void)tank_clock_sync_poll(&svc->clock, svc->ops->now_ms(svc->ctx));
	if (!svc->attempted) {
		return;
	}
	(void)k_mutex_lock(svc->lock, K_FOREVER);
	*svc->bt = svc->shadow;
	(void)k_mutex_unlock(svc->lock);
}

void tank_net_service_step(struct tank_net_service *svc)
{
	const bool link = svc->ops->link_up(svc->ctx);
	const bool address = link && svc->ops->has_address(svc->ctx);

	report_state(svc, link, address);
	if (address) {
		sync_clock(svc);
	}
}

static void service_main(void *p1, void *p2, void *p3)
{
	struct tank_net_service *svc = p1;

	ARG_UNUSED(p2);
	ARG_UNUSED(p3);
	do {
		tank_net_service_step(svc);
	} while (k_sem_take(&svc->stop, K_MSEC(svc->config.poll_ms)) != 0);
}

int tank_net_service_start(struct tank_net_service *svc)
{
	int err;

	if (svc == NULL || svc->ops == NULL) {
		return -EINVAL;
	}
	if (!atomic_cas(&service_running, 0, 1)) {
		return -EALREADY;
	}
	err = svc->ops->start(svc->ctx);
	if (err != 0) {
		atomic_set(&service_running, 0);
		return err;
	}
	(void)k_sem_init(&svc->stop, 0, 1);
	svc->tid = k_thread_create(&svc->thread, net_service_stack,
				   K_THREAD_STACK_SIZEOF(net_service_stack), service_main, svc,
				   NULL, NULL, SERVICE_PRIORITY, 0, K_NO_WAIT);
	return 0;
}

int tank_net_service_stop(struct tank_net_service *svc)
{
	if (svc == NULL || svc->tid == NULL) {
		return -EINVAL;
	}
	k_sem_give(&svc->stop);
	(void)k_thread_join(&svc->thread, K_FOREVER);
	svc->tid = NULL;
	atomic_set(&service_running, 0);
	return 0;
}

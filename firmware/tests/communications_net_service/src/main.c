/*
 * ztest suite for the network service (S-159): a fake network stands in for
 * the interface, DHCP and SNTP.
 */

#include <zephyr/ztest.h>

#include <errno.h>
#include <stdint.h>

#include "boot_time.h"
#include "net_service.h"

#define INTERVAL_MS 5000U
#define POLL_MS 10U
#define EPOCH_MS 1800000000000ULL

struct fake_net {
	bool link;
	bool address;
	int start_result;
	int sync_result;
	uint32_t up_ms;
	uint32_t query_ms;
	int starts;
	int syncs;
};

static int fake_start(void *ctx)
{
	struct fake_net *net = ctx;

	net->starts++;
	return net->start_result;
}

static bool fake_link(void *ctx)
{
	return ((struct fake_net *)ctx)->link;
}

static bool fake_address(void *ctx)
{
	return ((struct fake_net *)ctx)->address;
}

static int fake_sync(void *ctx, uint64_t *epoch_ms_out)
{
	struct fake_net *net = ctx;

	net->syncs++;
	net->up_ms += net->query_ms;
	*epoch_ms_out = EPOCH_MS;
	return net->sync_result;
}

static uint32_t fake_now(void *ctx)
{
	return ((struct fake_net *)ctx)->up_ms;
}

static const struct tank_net_ops ops = {.start = fake_start,
					.link_up = fake_link,
					.has_address = fake_address,
					.sync = fake_sync,
					.now_ms = fake_now};
static const struct tank_net_service_config config = {.sync_interval_ms = INTERVAL_MS,
						      .poll_ms = POLL_MS};
static const uint8_t boot_id[TANK_BOOT_ID_LEN] = {1};

static struct fake_net net;
static struct tank_boot_time bt;
static struct k_mutex lock;
static struct tank_net_service svc;

static void before(void *fixture)
{
	const struct tank_boot_time_config bt_cfg = {.agreement_limit_ms = 1000U};

	ARG_UNUSED(fixture);
	net = (struct fake_net){.link = true, .address = true, .up_ms = 1000U};
	k_mutex_init(&lock);
	zassert_ok(tank_boot_time_init(&bt, boot_id, &bt_cfg));
	zassert_ok(tank_net_service_init(&svc, &config, &bt, &lock, &ops, &net));
}

ZTEST(net_service, test_no_sync_without_link_or_address)
{
	net.link = false;
	tank_net_service_step(&svc);
	net.link = true;
	net.address = false;
	tank_net_service_step(&svc);

	zassert_equal(net.syncs, 0);
	zassert_false(tank_boot_time_known(&bt));
}

ZTEST(net_service, test_sync_sets_time_and_takes_off_the_query_time)
{
	struct tank_boot_time_stamp stamp;

	net.query_ms = 2000U;
	tank_net_service_step(&svc);

	/* The server's time was read at uptime 3000 ms. */
	zassert_ok(tank_boot_time_stamp(&bt, 3000U, &stamp));
	zassert_true(stamp.tk);
	zassert_equal(stamp.t_s, EPOCH_MS / 1000U);
}

ZTEST(net_service, test_failed_sync_is_retried_after_the_interval)
{
	net.sync_result = -ETIMEDOUT;
	tank_net_service_step(&svc);
	tank_net_service_step(&svc);
	zassert_equal(net.syncs, 1);
	zassert_false(tank_boot_time_known(&bt));
	zassert_equal(svc.stats.sync_errors, 1U);

	net.sync_result = 0;
	net.up_ms += INTERVAL_MS;
	tank_net_service_step(&svc);
	zassert_equal(net.syncs, 2);
	zassert_true(tank_boot_time_known(&bt));
}

ZTEST(net_service, test_time_stays_known_when_the_link_is_lost)
{
	tank_net_service_step(&svc);
	net.link = false;
	net.up_ms += INTERVAL_MS;
	tank_net_service_step(&svc);

	zassert_equal(net.syncs, 1);
	zassert_true(tank_boot_time_known(&bt));
}

ZTEST(net_service, test_thread_starts_once_and_stops)
{
	zassert_ok(tank_net_service_start(&svc));
	zassert_equal(tank_net_service_start(&svc), -EALREADY);
	k_sleep(K_MSEC(5 * POLL_MS));
	zassert_ok(tank_net_service_stop(&svc));

	zassert_equal(net.starts, 1);
	zassert_true(tank_boot_time_known(&bt));
	zassert_equal(tank_net_service_stop(&svc), -EINVAL);
}

ZTEST(net_service, test_failed_start_is_reported_and_can_be_retried)
{
	net.start_result = -ENODEV;
	zassert_equal(tank_net_service_start(&svc), -ENODEV);

	net.start_result = 0;
	zassert_ok(tank_net_service_start(&svc));
	zassert_ok(tank_net_service_stop(&svc));
}

ZTEST(net_service, test_invalid_arguments)
{
	const struct tank_net_service_config no_poll = {.sync_interval_ms = INTERVAL_MS};

	zassert_equal(tank_net_service_init(NULL, &config, &bt, &lock, &ops, &net), -EINVAL);
	zassert_equal(tank_net_service_init(&svc, &no_poll, &bt, &lock, &ops, &net), -EINVAL);
	zassert_equal(tank_net_service_start(NULL), -EINVAL);
	zassert_equal(tank_net_service_stop(NULL), -EINVAL);
}

ZTEST_SUITE(net_service, NULL, NULL, before, NULL, NULL);

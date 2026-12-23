/*
 * ztest suite for the device certificates (S-166), on native_sim's simulated
 * flash. The certificates are made here, signed by a throwaway key.
 */

#include <errno.h>
#include <string.h>

#include <mbedtls/x509_crt.h>
#include <psa/crypto.h>
#include <zephyr/drivers/flash.h>
#include <zephyr/storage/flash_map.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/crc.h>
#include <zephyr/ztest.h>

#include "device_certs.h"
#include "device_key.h"

#define DEV_ID "0123456789abcdef0123456789abcdef"
#define OTHER_ID "fedcba9876543210fedcba9876543210"
#define CERT_AREA DT_NODELABEL(slot1_partition)
#define AREA_OFFSET PARTITION_NODE_OFFSET(CERT_AREA)
#define ERASE_LEN 8192U
#define CERT_MAX 700U

static const struct device *const flash = PARTITION_NODE_DEVICE(CERT_AREA);
static struct tank_device_certs certs;
static uint8_t image[ERASE_LEN];
static psa_key_id_t ca_key;

static psa_key_id_t make_ca_key(void)
{
	psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
	psa_key_id_t id;

	psa_set_key_type(&attr, PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_SECP_R1));
	psa_set_key_bits(&attr, 256U);
	psa_set_key_algorithm(&attr, PSA_ALG_ECDSA(PSA_ALG_ANY_HASH));
	psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_SIGN_HASH);
	zassert_equal(psa_generate_key(&attr, &id), PSA_SUCCESS);
	return id;
}

/* Write a certificate for the given key and name into out, return its length. */
static size_t make_cert(psa_key_id_t key, const char *name, uint8_t *out)
{
	static uint8_t der[CERT_MAX];
	uint8_t serial = 1U;
	mbedtls_x509write_cert crt;
	mbedtls_pk_context subject;
	mbedtls_pk_context issuer;
	int len;

	mbedtls_x509write_crt_init(&crt);
	mbedtls_pk_init(&subject);
	mbedtls_pk_init(&issuer);
	zassert_ok(mbedtls_pk_wrap_psa(&subject, key));
	zassert_ok(mbedtls_pk_wrap_psa(&issuer, ca_key));
	mbedtls_x509write_crt_set_version(&crt, MBEDTLS_X509_CRT_VERSION_3);
	mbedtls_x509write_crt_set_md_alg(&crt, MBEDTLS_MD_SHA256);
	mbedtls_x509write_crt_set_subject_key(&crt, &subject);
	mbedtls_x509write_crt_set_issuer_key(&crt, &issuer);
	zassert_ok(mbedtls_x509write_crt_set_serial_raw(&crt, &serial, sizeof(serial)));
	zassert_ok(mbedtls_x509write_crt_set_validity(&crt, "20260101000000", "20310101000000"));
	zassert_ok(mbedtls_x509write_crt_set_issuer_name(&crt, "CN=test-ca"));
	zassert_ok(mbedtls_x509write_crt_set_subject_name(&crt, name));
	len = mbedtls_x509write_crt_der(&crt, der, sizeof(der));
	zassert_true(len > 0, "crt %d", len);
	memcpy(out, &der[sizeof(der) - (size_t)len], (size_t)len);
	mbedtls_x509write_crt_free(&crt);
	mbedtls_pk_free(&subject);
	mbedtls_pk_free(&issuer);
	return (size_t)len;
}

static void set_header(size_t device_len, size_t ca_len)
{
	const size_t body = MIN(device_len + ca_len, sizeof(image) - TANK_DEVICE_CERTS_HEADER_LEN);
	uint32_t crc;

	memcpy(image, "TKCT", 4U);
	sys_put_le32(1U, &image[4]);
	sys_put_le32((uint32_t)device_len, &image[8]);
	sys_put_le32((uint32_t)ca_len, &image[12]);
	crc = crc32_ieee(image, 16U);
	crc = crc32_ieee_update(crc, &image[TANK_DEVICE_CERTS_HEADER_LEN], body);
	sys_put_le32(crc, &image[16]);
}

/* Build an image with a device certificate for key and name, and a CA. */
static size_t build_image(psa_key_id_t key, const char *name)
{
	uint8_t *body = &image[TANK_DEVICE_CERTS_HEADER_LEN];
	const size_t device_len = make_cert(key, name, body);
	const size_t ca_len = make_cert(ca_key, "CN=test-ca", &body[device_len]);

	set_header(device_len, ca_len);
	return device_len;
}

static void flash_image(void)
{
	zassert_ok(flash_erase(flash, AREA_OFFSET, ERASE_LEN));
	zassert_ok(flash_write(flash, AREA_OFFSET, image, sizeof(image)));
}

static int load(void)
{
	return tank_device_certs_load(flash, AREA_OFFSET, ERASE_LEN, DEV_ID, &certs);
}

static void expect_refused(int err)
{
	flash_image();
	zassert_equal(load(), err);
	zassert_is_null(certs.device);
	zassert_is_null(certs.ca);
}

static void *setup(void)
{
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	ca_key = make_ca_key();
	return NULL;
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	memset(image, 0xFF, sizeof(image));
	zassert_ok(flash_erase(flash, AREA_OFFSET, ERASE_LEN));
}

ZTEST_SUITE(device_certs, NULL, setup, before_each, NULL, NULL);

ZTEST(device_certs, test_matching_certificates_are_handed_out)
{
	const size_t device_len = build_image(TANK_DEVICE_KEY_ID, "CN=" DEV_ID);
	const uint8_t *body = &image[TANK_DEVICE_CERTS_HEADER_LEN];

	flash_image();
	zassert_ok(load());
	zassert_equal(certs.device_len, device_len);
	zassert_mem_equal(certs.device, body, device_len);
	zassert_mem_equal(certs.ca, &body[device_len], certs.ca_len);
}

ZTEST(device_certs, test_nothing_loaded)
{
	expect_refused(-ENOENT);
}

ZTEST(device_certs, test_damage_is_found)
{
	(void)build_image(TANK_DEVICE_KEY_ID, "CN=" DEV_ID);
	image[TANK_DEVICE_CERTS_HEADER_LEN + 100U] ^= 1U;
	expect_refused(-EBADMSG);
}

ZTEST(device_certs, test_other_marker_or_version)
{
	(void)build_image(TANK_DEVICE_KEY_ID, "CN=" DEV_ID);
	image[0] = 'X';
	expect_refused(-EBADMSG);
	image[0] = 'T';
	image[4] = 2U;
	expect_refused(-EBADMSG);
}

ZTEST(device_certs, test_lengths_past_the_room_are_refused)
{
	static const size_t bad[][2] = {
	    {0U, 10U},
	    {10U, 0U},
	    {TANK_DEVICE_CERTS_MAX, 1U},
	    {1U, TANK_DEVICE_CERTS_MAX},
	    {UINT32_MAX, 2U},
	    {2U, UINT32_MAX},
	};

	ARRAY_FOR_EACH(bad, i)
	{
		set_header(bad[i][0], bad[i][1]);
		expect_refused(-EBADMSG);
	}
	/* Fits the buffer, but not the partition it is said to be in. */
	set_header(100U, 100U);
	flash_image();
	zassert_equal(tank_device_certs_load(flash, AREA_OFFSET, 200U, DEV_ID, &certs), -EBADMSG);
	zassert_equal(tank_device_certs_load(flash, AREA_OFFSET, 8U, DEV_ID, &certs), -EIO);
}

ZTEST(device_certs, test_unreadable_certificates)
{
	uint8_t *body = &image[TANK_DEVICE_CERTS_HEADER_LEN];
	size_t device_len;

	set_header(50U, 50U);
	expect_refused(-EILSEQ);

	device_len = build_image(TANK_DEVICE_KEY_ID, "CN=" DEV_ID);
	memset(&body[device_len], 0, 50U);
	set_header(device_len, 50U);
	expect_refused(-EILSEQ);
}

ZTEST(device_certs, test_certificate_of_another_device)
{
	static const char *const names[] = {
	    "CN=" OTHER_ID,
	    "O=" DEV_ID,
	    "CN=" DEV_ID ",O=x",
	    "CN=0123",
	};

	ARRAY_FOR_EACH(names, i)
	{
		(void)build_image(TANK_DEVICE_KEY_ID, names[i]);
		expect_refused(-ENXIO);
	}
}

ZTEST(device_certs, test_certificate_of_another_key)
{
	(void)build_image(ca_key, "CN=" DEV_ID);
	expect_refused(-EACCES);
}

ZTEST(device_certs, test_bad_arguments)
{
	zassert_equal(tank_device_certs_load(NULL, 0, ERASE_LEN, DEV_ID, &certs), -EINVAL);
	zassert_equal(tank_device_certs_load(flash, 0, ERASE_LEN, NULL, &certs), -EINVAL);
	zassert_equal(tank_device_certs_load(flash, 0, ERASE_LEN, DEV_ID, NULL), -EINVAL);
}

ZTEST(device_certs, test_every_result_has_its_own_reason)
{
	static const int results[] = {0, -ENOENT, -EBADMSG, -EILSEQ, -ENXIO, -EACCES, -EIO};

	ARRAY_FOR_EACH(results, i)
	{
		for (size_t j = 0U; j < i; j++) {
			zassert_true(strcmp(tank_device_certs_reason(results[i]),
					    tank_device_certs_reason(results[j])) != 0);
		}
	}
}

/*
 * ztest suite for the device key (S-163), with real PSA crypto and storage on
 * native_sim's simulated flash.
 */

#include <errno.h>
#include <string.h>

#include <mbedtls/x509_csr.h>
#include <psa/crypto.h>
#include <psa/internal_trusted_storage.h>
#include <zephyr/ztest.h>

#include "device_key.h"

#define DEV_ID "0123456789abcdef0123456789abcdef"
#define PUBLIC_KEY_MAX PSA_EXPORT_PUBLIC_KEY_OUTPUT_SIZE(KEY_TYPE, KEY_BITS)
#define KEY_BITS 256U
#define KEY_TYPE PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_SECP_R1)
#define KEY_ALG PSA_ALG_ECDSA(PSA_ALG_ANY_HASH)

static char pem[TANK_DEVICE_KEY_CSR_MAX];

static void read_public_key(uint8_t *out, size_t *len)
{
	/* Drop PSA's copy in RAM, so the key is read from flash again. */
	zassert_equal(psa_purge_key(TANK_DEVICE_KEY_ID), PSA_SUCCESS);
	zassert_equal(psa_export_public_key(TANK_DEVICE_KEY_ID, out, PUBLIC_KEY_MAX, len),
		      PSA_SUCCESS);
}

static void make_other_key(psa_key_usage_t usage)
{
	psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
	psa_key_id_t id;

	psa_set_key_id(&attr, TANK_DEVICE_KEY_ID);
	psa_set_key_lifetime(&attr, PSA_KEY_LIFETIME_PERSISTENT);
	psa_set_key_type(&attr, KEY_TYPE);
	psa_set_key_bits(&attr, KEY_BITS);
	psa_set_key_algorithm(&attr, KEY_ALG);
	psa_set_key_usage_flags(&attr, usage);
	zassert_equal(psa_generate_key(&attr, &id), PSA_SUCCESS);
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	zassert_equal(psa_crypto_init(), PSA_SUCCESS);
	(void)psa_destroy_key(TANK_DEVICE_KEY_ID);
	(void)psa_its_remove(TANK_DEVICE_KEY_MADE_UID);
}

ZTEST_SUITE(device_key, NULL, NULL, before_each, NULL, NULL);

ZTEST(device_key, test_made_once_and_kept)
{
	uint8_t first[PUBLIC_KEY_MAX];
	uint8_t second[PUBLIC_KEY_MAX];
	size_t first_len;
	size_t second_len;
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_true(made);
	read_public_key(first, &first_len);

	zassert_ok(tank_device_key_prepare(&made));
	zassert_false(made, "the stored key is used");
	read_public_key(second, &second_len);
	zassert_equal(first_len, second_len);
	zassert_mem_equal(first, second, first_len);
}

ZTEST(device_key, test_private_key_cannot_be_exported)
{
	uint8_t out[PSA_EXPORT_KEY_OUTPUT_SIZE(KEY_TYPE, KEY_BITS)];
	size_t len;
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_equal(psa_export_key(TANK_DEVICE_KEY_ID, out, sizeof(out), &len),
		      PSA_ERROR_NOT_PERMITTED);
}

ZTEST(device_key, test_lost_key_is_an_error_not_a_new_identity)
{
	psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_equal(psa_destroy_key(TANK_DEVICE_KEY_ID), PSA_SUCCESS);
	zassert_equal(tank_device_key_prepare(&made), -ENOENT);
	zassert_false(made);
	zassert_not_equal(psa_get_key_attributes(TANK_DEVICE_KEY_ID, &attr), PSA_SUCCESS,
			  "no new key was made");
}

ZTEST(device_key, test_power_cut_before_the_mark_is_repaired)
{
	struct psa_storage_info_t info;
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_equal(psa_its_remove(TANK_DEVICE_KEY_MADE_UID), PSA_SUCCESS);
	zassert_ok(tank_device_key_prepare(&made));
	zassert_false(made);
	zassert_equal(psa_its_get_info(TANK_DEVICE_KEY_MADE_UID, &info), PSA_SUCCESS);
}

ZTEST(device_key, test_an_exportable_key_is_refused)
{
	bool made;

	make_other_key(PSA_KEY_USAGE_SIGN_HASH | PSA_KEY_USAGE_EXPORT);
	zassert_equal(tank_device_key_prepare(&made), -EBADMSG);
}

ZTEST(device_key, test_csr_names_the_device_and_verifies)
{
	mbedtls_x509_csr csr;
	uint8_t hash[PSA_HASH_LENGTH(PSA_ALG_SHA_256)];
	char subject[64];
	size_t len;
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_ok(tank_device_key_csr(DEV_ID, pem, sizeof(pem)));

	mbedtls_x509_csr_init(&csr);
	zassert_ok(mbedtls_x509_csr_parse(&csr, (const unsigned char *)pem, strlen(pem) + 1U));
	zassert_true(mbedtls_x509_dn_gets(subject, sizeof(subject), &csr.subject) > 0);
	zassert_str_equal(subject, "CN=" DEV_ID);
	zassert_equal(
	    psa_hash_compute(PSA_ALG_SHA_256, csr.cri.p, csr.cri.len, hash, sizeof(hash), &len),
	    PSA_SUCCESS);
	/* The CSR's own public key checks its signature, as a CA does. */
	zassert_ok(mbedtls_pk_verify(&csr.pk, MBEDTLS_MD_SHA256, hash, len,
				     csr.MBEDTLS_PRIVATE(sig).p, csr.MBEDTLS_PRIVATE(sig).len));
	mbedtls_x509_csr_free(&csr);
}

ZTEST(device_key, test_csr_needs_a_key_and_room)
{
	bool made;

	zassert_equal(tank_device_key_csr(DEV_ID, pem, sizeof(pem)), -EIO, "no key yet");
	zassert_ok(tank_device_key_prepare(&made));
	zassert_equal(tank_device_key_csr(DEV_ID, pem, 64U), -EIO);
}

ZTEST(device_key, test_bad_arguments)
{
	static const char *const bad[] = {"", "a,O=b", "a b", "a/b", DEV_ID "0"};

	zassert_equal(tank_device_key_prepare(NULL), -EINVAL);
	zassert_equal(tank_device_key_csr(NULL, pem, sizeof(pem)), -EINVAL);
	zassert_equal(tank_device_key_csr(DEV_ID, NULL, sizeof(pem)), -EINVAL);
	ARRAY_FOR_EACH(bad, i)
	{
		zassert_equal(tank_device_key_csr(bad[i], pem, sizeof(pem)), -EINVAL, "id %u",
			      (unsigned int)i);
	}
}

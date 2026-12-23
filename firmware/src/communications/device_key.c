/* See device_key.h. */

#include "device_key.h"

#include <ctype.h>
#include <errno.h>
#include <stdint.h>
#include <string.h>

#include <mbedtls/pk.h>
#include <mbedtls/x509_csr.h>
#include <psa/internal_trusted_storage.h>

#include "record_cbor.h" /* TANK_RECORD_DEV_ID_MAX */

#define KEY_BITS 256U
#define KEY_TYPE PSA_KEY_TYPE_ECC_KEY_PAIR(PSA_ECC_FAMILY_SECP_R1)
#define KEY_ALG PSA_ALG_ECDSA(PSA_ALG_ANY_HASH)
#define SUBJECT_PREFIX "CN="

static int check_stored_key(const psa_key_attributes_t *attr)
{
	const psa_key_usage_t usage = psa_get_key_usage_flags(attr);

	if (psa_get_key_type(attr) != KEY_TYPE || psa_get_key_bits(attr) != KEY_BITS ||
	    psa_get_key_algorithm(attr) != KEY_ALG || (usage & PSA_KEY_USAGE_SIGN_HASH) == 0U ||
	    (usage & PSA_KEY_USAGE_EXPORT) != 0U) {
		return -EBADMSG;
	}
	return 0;
}

static int make_key(void)
{
	psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
	psa_key_id_t id;

	psa_set_key_id(&attr, TANK_DEVICE_KEY_ID);
	psa_set_key_lifetime(&attr, PSA_KEY_LIFETIME_PERSISTENT);
	psa_set_key_type(&attr, KEY_TYPE);
	psa_set_key_bits(&attr, KEY_BITS);
	psa_set_key_algorithm(&attr, KEY_ALG);
	psa_set_key_usage_flags(&attr, PSA_KEY_USAGE_SIGN_HASH);
	return (psa_generate_key(&attr, &id) == PSA_SUCCESS) ? 0 : -EIO;
}

static int mark_made(void)
{
	const uint8_t mark = 1U;

	return (psa_its_set(TANK_DEVICE_KEY_MADE_UID, sizeof(mark), &mark, PSA_STORAGE_FLAG_NONE) ==
		PSA_SUCCESS)
		   ? 0
		   : -EIO;
}

int tank_device_key_prepare(bool *made)
{
	psa_key_attributes_t attr = PSA_KEY_ATTRIBUTES_INIT;
	struct psa_storage_info_t info;
	psa_status_t key;
	psa_status_t mark;
	int err;

	if (made == NULL) {
		return -EINVAL;
	}
	*made = false;
	if (psa_crypto_init() != PSA_SUCCESS) {
		return -EIO;
	}
	key = psa_get_key_attributes(TANK_DEVICE_KEY_ID, &attr);
	mark = psa_its_get_info(TANK_DEVICE_KEY_MADE_UID, &info);
	if (mark != PSA_SUCCESS && mark != PSA_ERROR_DOES_NOT_EXIST) {
		return -EIO;
	}
	if (key == PSA_SUCCESS) {
		err = check_stored_key(&attr);
		psa_reset_key_attributes(&attr);
	} else if (key != PSA_ERROR_INVALID_HANDLE && key != PSA_ERROR_DOES_NOT_EXIST) {
		err = -EIO;
	} else if (mark == PSA_SUCCESS) {
		err = -ENOENT;
	} else {
		err = make_key();
		*made = (err == 0);
	}
	/* Also repairs a power cut between making the key and marking it. */
	if (err == 0 && mark != PSA_SUCCESS) {
		err = mark_made();
	}
	return err;
}

/* Write "CN=<dev_id>" into subject. The set allowed needs no X.509 escaping. */
static int format_subject(const char *dev_id, char *subject)
{
	const size_t prefix = sizeof(SUBJECT_PREFIX) - 1U;
	size_t n = 0U;

	while (dev_id[n] != '\0') {
		const char c = dev_id[n];

		if (n == TANK_RECORD_DEV_ID_MAX ||
		    (isalnum((unsigned char)c) == 0 && c != '-' && c != '_')) {
			return -EINVAL;
		}
		n++;
	}
	if (n == 0U) {
		return -EINVAL;
	}
	memcpy(subject, SUBJECT_PREFIX, prefix);
	memcpy(&subject[prefix], dev_id, n + 1U);
	return 0;
}

int tank_device_key_csr(const char *dev_id, char *pem, size_t cap)
{
	char subject[sizeof(SUBJECT_PREFIX) + TANK_RECORD_DEV_ID_MAX];
	mbedtls_x509write_csr csr;
	mbedtls_pk_context pk;
	int rc;

	if (dev_id == NULL || pem == NULL || format_subject(dev_id, subject) != 0) {
		return -EINVAL;
	}
	mbedtls_x509write_csr_init(&csr);
	mbedtls_pk_init(&pk);
	rc = mbedtls_pk_wrap_psa(&pk, TANK_DEVICE_KEY_ID);
	if (rc == 0) {
		rc = mbedtls_x509write_csr_set_subject_name(&csr, subject);
	}
	if (rc == 0) {
		mbedtls_x509write_csr_set_key(&csr, &pk);
		mbedtls_x509write_csr_set_md_alg(&csr, MBEDTLS_MD_SHA256);
		rc = mbedtls_x509write_csr_pem(&csr, (unsigned char *)pem, cap);
	}
	mbedtls_x509write_csr_free(&csr);
	mbedtls_pk_free(&pk);
	return (rc == 0) ? 0 : -EIO;
}

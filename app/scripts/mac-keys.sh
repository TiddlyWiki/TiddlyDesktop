# For release.yml, on a Mac: source scripts/mac-keys.sh
# Makes of the secrets of the repository what electron-builder wants to have, see for-mac.js:
#   CERTIFICATE, CSC_KEY_PASSWORD                 a "Developer ID Application" certificate with its key, as base64 of a .p12
#   NOTARY_KEY, APPLE_API_KEY_ID, APPLE_API_ISSUER  a key for App Store Connect, the .p8 as it is or as base64
# In a fork there are none of them. Then nothing is signed.
wrong() { echo "::error::$1"; exit 1; }

if [ -z "$CERTIFICATE" ]; then
	unset CSC_KEY_PASSWORD APPLE_API_KEY_ID APPLE_API_ISSUER
	echo "There is no certificate, so nothing is signed."
else
	for one in CSC_KEY_PASSWORD NOTARY_KEY APPLE_API_KEY_ID APPLE_API_ISSUER; do
		[ -n "${!one}" ] || wrong "There is a certificate, but $one is empty."
	done
	keys=$(mktemp -d) && chmod 700 "$keys"
	printf '%s' "$CERTIFICATE" | base64 --decode > "$keys/certificate.p12" || wrong "APPLE_CERTIFICATE_BASE64 is not base64."
	case $NOTARY_KEY in
		*"-----BEGIN"*) printf '%s\n' "$NOTARY_KEY" > "$keys/notary.p8";;
		*) printf '%s' "$NOTARY_KEY" | base64 --decode > "$keys/notary.p8" && grep -q -e "-----BEGIN" "$keys/notary.p8" || wrong "APP_STORE_CONNECT_API_KEY is not the text of a .p8 file, and not its base64.";;
	esac
	# Apple has several kinds of certificates. With another one, everything would be built, and only Apple would say no
	security create-keychain -p "" "$keys/kind.keychain"
	security import "$keys/certificate.p12" -k "$keys/kind.keychain" -P "$CSC_KEY_PASSWORD" >/dev/null || wrong "The certificate can not be opened. APPLE_CERTIFICATE_PASSWORD may belong to another one."
	kinds=$(security find-identity "$keys/kind.keychain" | sed -n 's/^ *[0-9][0-9]*) [0-9A-F]* "\([^:"]*\).*/\1/p' | sort -u | paste -sd , -)
	security delete-keychain "$keys/kind.keychain"
	case ",$kinds," in
		*",Developer ID Application,"*) ;;
		*) wrong "The certificate is of the kind \"${kinds:-without its key}\". For programs outside the App Store, it has to be a \"Developer ID Application\".";;
	esac
	export CSC_LINK="$keys/certificate.p12" APPLE_API_KEY="$keys/notary.p8"
	echo "The programs are signed, and Apple has a look at them."
fi
unset CERTIFICATE NOTARY_KEY

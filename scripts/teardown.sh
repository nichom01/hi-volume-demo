#!/usr/bin/env bash
set -euo pipefail

# Matches setup.sh defaults
CLUSTER_NAME="${CLUSTER_NAME:-demo}"
NAMESPACE="${NAMESPACE:-demo}"

YES=false
NAMESPACE_ONLY=false

usage() {
	echo "Usage: $(basename "$0") [options]"
	echo ""
	echo "Stand down hi-volume-demo. Default: delete the entire kind cluster (same as undoing setup.sh)."
	echo ""
	echo "Options:"
	echo "  -y, --yes              Skip confirmation"
	echo "  -n, --namespace-only   helm uninstall Redpanda + delete namespace demo (kind cluster stays)"
	echo "  -h, --help             Show this help"
}

while [[ $# -gt 0 ]]; do
	case "$1" in
	-y | --yes)
		YES=true
		shift
		;;
	-n | --namespace-only)
		NAMESPACE_ONLY=true
		shift
		;;
	-h | --help)
		usage
		exit 0
		;;
	*)
		echo "Unknown option: $1"
		usage
		exit 1
		;;
	esac
done

if [[ "${YES}" != true ]]; then
	if [[ "${NAMESPACE_ONLY}" == true ]]; then
		read -r -p "Remove Helm + namespace '${NAMESPACE}' on kind cluster '${CLUSTER_NAME}' (keep cluster)? [y/N] " ans
	else
		read -r -p "Delete kind cluster '${CLUSTER_NAME}' (full teardown)? [y/N] " ans
	fi
	case "${ans}" in
	[yY] | [yY][eE][sS]) ;;
	*)
		echo "Aborted."
		exit 1
		;;
	esac
fi

if [[ "${NAMESPACE_ONLY}" == true ]]; then
	if ! kind get clusters 2>/dev/null | grep -qx "${CLUSTER_NAME}"; then
		echo "kind cluster '${CLUSTER_NAME}' not found."
		exit 1
	fi
	kubectl config use-context "kind-${CLUSTER_NAME}"
	helm uninstall redpanda -n "${NAMESPACE}" 2>/dev/null || true
	kubectl delete namespace "${NAMESPACE}" --wait=true --ignore-not-found
	echo "Namespace '${NAMESPACE}' removed; kind cluster '${CLUSTER_NAME}' is still running."
	exit 0
fi

kind delete cluster --name "${CLUSTER_NAME}"
echo "kind cluster '${CLUSTER_NAME}' deleted."

# Arranca el servidor. En la imagen (Dockerfile) PostgREST ya viene; sin ella, se baja fijado por sha256.
set -e
export NODE_ENV=production
export DENO_DIR="${DENO_DIR:-/data/deno}"
if ! command -v postgrest >/dev/null; then
  case "$(uname -m)" in
    x86_64) a=x86-64 h=b71a3d14938c9539d04080d14ecfb21bf2ee010feb8f20261abd38eabcaf2fac ;;
    *) a=aarch64 h=1503b44f19e306e1419360db2c3ad2cf114f4b5bab64b269b87ed1e9b7ee3d38 ;;
  esac
  wget -qO /tmp/pgrst.tar.xz "https://github.com/PostgREST/postgrest/releases/download/v16.8/postgrest-v16.8-linux-static-$a.tar.xz"
  echo "$h  /tmp/pgrst.tar.xz" | sha256sum -c -
  tar -xJf /tmp/pgrst.tar.xz -C /tmp
  export POSTGREST_BIN=/tmp/postgrest
fi
exec deno run --no-lock --node-modules-dir=none -A server.ts

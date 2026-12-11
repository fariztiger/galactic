(
set -e
if [ -e .devcontainer ] && [ "${ZK_FORCE:-0}" != "1" ]; then echo "STOP: .devcontainer dah wujud. Guna ZK_FORCE=1 untuk overwrite."; exit 1; fi
tmp=$(mktemp -d)
git clone --depth 1 --branch arena/9201b65f-budgetworkplace --filter=blob:none --sparse https://github.com/fariztiger/budgetworkplace.git "$tmp/bw"
(cd "$tmp/bw" && git sparse-checkout set zkcodespace-template)
cp -r "$tmp/bw/zkcodespace-template/.devcontainer" .
mkdir -p scripts
cp "$tmp/bw/zkcodespace-template/scripts/build-status.sh" scripts/build-status.sh
cp "$tmp/bw/zkcodespace-template/.gitignore.snippet" .gitignore.zkcodespace
chmod +x .devcontainer/setup.sh scripts/build-status.sh
rm -rf "$tmp"
echo "zkCODESPACE installed. Semak .gitignore.zkcodespace, commit, rebuild."
)

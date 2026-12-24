{
  description = "nook: a read-only viewer for your local Claude Code sessions";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";

  outputs = { nixpkgs, ... }:
    let
      # macOS for the Mac, Linux for agent VMs.
      systems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      # The `nook` command (#58): `nix run . -- <folder>`, `nix profile install .`, or from a Nix configuration.
      packages = forAll (pkgs: rec {
        default = nook;
        nook = pkgs.buildNpmPackage {
          pname = "nook";
          version = (builtins.fromJSON (builtins.readFile ./server/package.json)).version;
          src = pkgs.lib.fileset.toSource {
            root = ./.;
            fileset = pkgs.lib.fileset.unions [ ./package.json ./package-lock.json ./tsconfig.json ./contract ./server ./web ];
          };
          nodejs = pkgs.nodejs_22;
          # Reads the hashes from package-lock.json, so there is none to update here.
          npmDeps = pkgs.importNpmLock { npmRoot = ./.; };
          npmConfigHook = pkgs.importNpmLock.npmConfigHook;
          npmFlags = [ "--ignore-scripts" ];
          npmBuildFlags = [ "--workspace=@nook/web" ];
          nativeBuildInputs = [ pkgs.makeWrapper ];
          # Node runs the TypeScript as it is; the server has no dependency but the contract.
          installPhase = ''
            runHook preInstall
            app=$out/lib/nook
            mkdir -p $app/server $app/contract $app/web $app/node_modules/@nook
            cp -r server/package.json server/src $app/server/
            cp -r contract/package.json contract/src $app/contract/
            cp -r web/dist-server $app/web/
            find $app -name '*.test.ts' -delete
            rm -rf $app/server/src/sessions/fixtures
            ln -s ../../contract $app/node_modules/@nook/contract
            makeWrapper ${pkgs.nodejs_22}/bin/node $out/bin/nook --add-flags "--disable-warning=ExperimentalWarning $app/server/src/cli.ts"
            runHook postInstall
          '';
          doInstallCheck = true;
          installCheckPhase = "HOME=$TMPDIR $out/bin/nook --help | grep -q 'nook restore' && $out/bin/nook --version | grep -qF ${(builtins.fromJSON (builtins.readFile ./server/package.json)).version}";
          meta.mainProgram = "nook";
        };
      });

      devShells = forAll (pkgs: {
        # The same shell runs locally and in CI (fullstack.yml, frontend.yml).
        default = pkgs.mkShell { packages = [ pkgs.nodejs_22 pkgs.just ]; };
      });
    };
}

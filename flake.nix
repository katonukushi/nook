{
  description = "nook: a minimal, per-workspace web chat for your local Claude Code sessions";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-26.05-darwin";

  outputs = { nixpkgs, ... }:
    let
      # macOS for the Mac, Linux for agent VMs.
      systems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAll = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAll (pkgs: {
        # The same shell runs locally and in CI (fullstack.yml, frontend.yml).
        default = pkgs.mkShell { packages = [ pkgs.nodejs_22 pkgs.just ]; };
      });
    };
}

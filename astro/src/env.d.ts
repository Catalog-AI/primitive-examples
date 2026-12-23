declare namespace App {
  interface Locals {
    jobs: {
      client: import("@primitivesystemsdev/sdk").Jobs;
      version: string;
      target: string;
      label: string;
    };
  }
}

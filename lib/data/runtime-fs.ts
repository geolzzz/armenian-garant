// Reads data files (public/data, data/processed) at run time. Turbopack analyses
// readFile(path.join(process.cwd(), …, dynamic)) and treats every matching file in the project as
// a possible dependency of the bundle; with tens of thousands of JSON files the build runs out of
// memory. fs is loaded through an ignored dynamic import, so these reads are not analysed.
type Fs = typeof import("node:fs/promises");

let fsPromise: Promise<Fs> | undefined;

export async function readRuntimeFile(file: string): Promise<string> {
  fsPromise ??= import(/* turbopackIgnore: true */ "node:fs/promises") as Promise<Fs>;
  return (await fsPromise).readFile(file, "utf8");
}

export async function readRuntimeDir(dir: string): Promise<string[]> {
  fsPromise ??= import(/* turbopackIgnore: true */ "node:fs/promises") as Promise<Fs>;
  return (await fsPromise).readdir(dir);
}

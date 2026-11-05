#!/usr/bin/env node
// scripts/check-overture-release.mjs
// Lists available Overture Maps PMTiles releases from the public S3 bucket

const LIST_URL =
  'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=tiles/&delimiter=/';

async function checkReleases() {
  const res = await fetch(LIST_URL);
  if (!res.ok) {
    throw new Error(`Failed to list Overture S3 bucket: HTTP ${res.status}`);
  }
  const xml = await res.text();
  const releases = [...xml.matchAll(/<Prefix>tiles\/([^/<]+)\/<\/Prefix>/g)]
    .map((m) => m[1])
    .sort();

  console.log('Available Overture Maps PMTiles releases:');
  for (const r of releases) {
    console.log(`  - ${r}`);
  }
  if (releases.length > 0) {
    console.log(`\nLatest release:   ${releases[releases.length - 1]}`);
    if (releases.length > 1) {
      console.log(`Fallback release: ${releases[releases.length - 2]}`);
    }
  }
}

checkReleases().catch((err) => {
  console.error(err);
  process.exit(1);
});

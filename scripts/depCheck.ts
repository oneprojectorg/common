import { execSync } from 'child_process';
import * as fs from 'fs';
import * as yaml from 'js-yaml';
import * as path from 'path';

// Add this function at the beginning of the file
function checkGitStatus() {
  try {
    // Check for uncommitted changes
    const status = execSync('git status --porcelain').toString().trim();

    if (status) {
      console.error('Error: There are uncommitted changes in the repository.');
      console.error(
        'Please commit or stash your changes before running depCheck.',
        'This prevents accidental commits of partially updated dependency states.',
      );
      process.exit(1);
    }

    // Check for staged files
    const stagedFiles = execSync('git diff --name-only --cached')
      .toString()
      .trim();

    if (stagedFiles) {
      console.error('Error: There are staged files in the repository.');
      console.error(
        'Please commit or unstage your changes before running depCheck.',
        'This prevents accidental commits of partially updated dependency states.',
      );
      process.exit(1);
    }

    console.log('Git status check passed. Proceeding with depCheck...');
  } catch (error) {
    console.error('Error checking Git status:', error);
    process.exit(1);
  }
}

// Function to find directories containing package.json files (one level deep)
function findPackageDirs(dir: string): string[] {
  const results: string[] = [];

  // Check if the directory exists
  if (!fs.existsSync(dir)) {
    console.warn(`Directory does not exist: ${dir}`);

    return results;
  }

  const files = fs.readdirSync(dir);

  console.log(`Files in ${dir}:`, files);

  for (const file of files) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);

    if (stat.isDirectory()) {
      const packageJsonPath = path.join(filePath, 'package.json');

      if (fs.existsSync(packageJsonPath)) {
        results.push(path.resolve(filePath));
      }
    }
  }

  return results;
}

// Scans all workspaces, identifies dependencies used in multiple packages,
// and hoists them to the root package.json devDependencies and to the
// overrides in pnpm-workspace.yaml to ensure version consistency across the monorepo.
function handleMultiuse() {
  // Read pnpm-workspace.yaml
  const workspaceConfig = yaml.load(
    fs.readFileSync('pnpm-workspace.yaml', 'utf8'),
  ) as { packages: string[] };

  // Get workspace roots
  const workspaceRoots = workspaceConfig.packages.map((glob) =>
    glob.replace('/*', ''),
  );

  // Find package directories in each workspace root
  const packageDirs: string[] = [];

  for (const root of workspaceRoots) {
    packageDirs.push(...findPackageDirs(root));
  }

  // Object to store dependencies, their importing packages, and versions
  const dependencyUsage: {
    [key: string]: { packages: Set<string>; versions: Set<string> };
  } = {};

  // Iterate through each package directory
  for (const packageDir of packageDirs) {
    const packageJsonPath = path.join(packageDir, 'package.json');
    const packageJson = JSON.parse(
      fs.readFileSync(packageJsonPath, 'utf8'),
    ) as {
      name: string;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const packageName = packageJson.name;

    // Combine dependencies and devDependencies
    const allDependencies = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies,
    };

    // Add each dependency to the dependencyUsage object
    for (const [dep, version] of Object.entries(allDependencies)) {
      // Skip internal workspace packages
      if (dep.startsWith('@op')) {
        continue;
      }

      if (!dependencyUsage[dep]) {
        dependencyUsage[dep] = { packages: new Set(), versions: new Set() };
      }

      dependencyUsage[dep].packages.add(packageName);
      dependencyUsage[dep].versions.add(version);
    }
  }

  // Filter for dependencies used in 2 or more packages
  const multiuseDependencies = Object.entries(dependencyUsage)

    .filter(([_, { packages }]) => packages.size >= 2)
    .map(([dep, { packages, versions }]) => ({
      dep,
      packages: Array.from(packages),
      versions: Array.from(versions),
    }));

  // Read the root package.json
  const rootPackageJsonPath = path.resolve(
    import.meta.dirname,
    '..',
    'package.json',
  );
  const rootPackageJson = JSON.parse(
    fs.readFileSync(rootPackageJsonPath, 'utf8'),
  ) as {
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
  };

  // Combine dependencies and devDependencies from root package.json
  const rootDependencies = {
    ...rootPackageJson.dependencies,
    ...rootPackageJson.devDependencies,
  };

  // Check which multiuse dependencies are not in the root package.json
  const missingInRoot = multiuseDependencies.filter(
    ({ dep }) => !rootDependencies[dep],
  );

  // Add missing dependencies to root package.json and the workspace overrides
  const catalogEntries = missingInRoot.map(({ dep, versions }) => {
    // Choose the most common version found across workspaces, or the first one if tied.
    const mostCommonVersion = versions.reduce((a, b, _i, arr) =>
      arr.filter((v) => v === a).length >= arr.filter((v) => v === b).length
        ? a
        : b,
    );

    // Ensure devDependencies object exists
    if (!rootPackageJson.devDependencies) {
      rootPackageJson.devDependencies = {};
    }

    // The chosen version goes into the catalog; root devDependencies refer to it.
    rootPackageJson.devDependencies[dep] = 'catalog:';

    return { dep, version: mostCommonVersion };
  });

  // Write updated root package.json
  fs.writeFileSync(
    rootPackageJsonPath,
    `${JSON.stringify(rootPackageJson, null, 2)}\n`,
  );

  addWorkspaceCatalogOverrides(catalogEntries);

  // Print results
  console.log('Multiuse dependencies:');
  multiuseDependencies.forEach(({ dep, packages, versions }) => {
    const versionString =
      versions.length === 1
        ? versions[0]
        : `Multiple versions: ${versions.join(', ')}`;

    console.log(`${dep} (${versionString}): ${packages.join(', ')}`);
  });

  console.log(
    '\nAdded to root package.json devDependencies and pnpm-workspace.yaml catalog and overrides:',
  );
  catalogEntries.forEach(({ dep, version }) => {
    console.log(`${dep}: ${version}`);
  });
}

// Puts each dependency's version in the default catalog and points its
// override at the catalog, so every workspace uses the catalog version. An
// existing catalog entry is kept and an existing override is replaced. Edits
// lines instead of dumping the parsed YAML, because a dump drops the comments
// in pnpm-workspace.yaml.
function addWorkspaceCatalogOverrides(
  entries: { dep: string; version: string }[],
) {
  if (entries.length === 0) {
    return;
  }

  const lines = fs
    .readFileSync('pnpm-workspace.yaml', 'utf8')
    .trimEnd()
    .split('\n');

  for (const { dep, version } of entries) {
    if (findBlockEntryIndex({ lines, block: 'catalog:', key: dep }) === -1) {
      setBlockEntry({
        lines,
        block: 'catalog:',
        key: dep,
        entry: `  '${dep}': '${version}'`,
      });
    }

    setBlockEntry({
      lines,
      block: 'overrides:',
      key: dep,
      entry: `  '${dep}': 'catalog:'`,
    });
  }

  fs.writeFileSync('pnpm-workspace.yaml', `${lines.join('\n')}\n`);
}

// Replaces the line for `key` in the top-level `block` mapping, or adds it at
// the end of the block. Adds the block when it is missing.
function setBlockEntry({
  lines,
  block,
  key,
  entry,
}: {
  lines: string[];
  block: string;
  key: string;
  entry: string;
}) {
  const existingIndex = findBlockEntryIndex({ lines, block, key });

  if (existingIndex !== -1) {
    lines[existingIndex] = entry;

    return;
  }

  if (!lines.includes(block)) {
    lines.push(block);
  }

  lines.splice(getBlockEndIndex({ lines, block }), 0, entry);
}

function findBlockEntryIndex({
  lines,
  block,
  key,
}: {
  lines: string[];
  block: string;
  key: string;
}) {
  const blockIndex = lines.indexOf(block);

  if (blockIndex === -1) {
    return -1;
  }

  const blockEndIndex = getBlockEndIndex({ lines, block });

  return lines.findIndex(
    (line, index) =>
      index > blockIndex &&
      index < blockEndIndex &&
      getOverrideKey(line) === key,
  );
}

function getBlockEndIndex({
  lines,
  block,
}: {
  lines: string[];
  block: string;
}) {
  const blockIndex = lines.indexOf(block);
  const nextTopLevelIndex = lines.findIndex(
    (line, index) => index > blockIndex && /^[^\s#]/.test(line),
  );

  return nextTopLevelIndex === -1 ? lines.length : nextTopLevelIndex;
}

// Reads the key of an indented `key: value` line; the key can be unquoted,
// single-quoted or double-quoted.
function getOverrideKey(line: string) {
  const match = /^\s+(?:'([^']+)'|"([^"]+)"|([^\s'"#][^:]*)):(?:\s|$)/.exec(
    line,
  );

  return match?.[1] ?? match?.[2] ?? match?.[3];
}

// Main script execution logic
async function main() {
  const args = process.argv.slice(2);

  if (!args.includes('--multiuse')) {
    console.log('Please specify the --multiuse flag.');
    process.exit(1);
  }

  // Perform a safety check to ensure no uncommitted/staged changes exist
  checkGitStatus();

  console.log('Running in --multiuse mode: Checking for shared dependencies...');
  handleMultiuse();
  console.log('Finished checking shared dependencies.');
}

main().catch((error) => {
  console.error('An error occurred:', error);
  process.exit(1);
});

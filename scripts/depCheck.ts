import { execSync } from 'child_process';
import * as fs from 'fs';
import * as yaml from 'js-yaml';
import * as path from 'path';

// Add this function at the beginning of the file
function checkGitStatus() {
  try {
    // Check for uncommitted changes
    const status = execSync('git status --porcelain').toString().trim();
    const changedPaths = status
      .split('\n')
      .map((line) => line.trim().replace(/^\S+\s+/, ''));

    // pnpm runs an install before `pnpm deps:override` when the lockfile does
    // not match package.json (verifyDepsBeforeRun), and that install writes
    // pnpm-lock.yaml.
    if (changedPaths.length === 1 && changedPaths[0] === 'pnpm-lock.yaml') {
      console.error('Error: pnpm-lock.yaml has uncommitted changes.');
      console.error(
        'If pnpm ran an install before this script, the lockfile did not match package.json.',
        'Commit pnpm-lock.yaml, then run pnpm deps:override again.',
      );
      process.exit(1);
    }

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
  missingInRoot.forEach(({ dep, versions }) => {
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

    // Add the dependency to root devDependencies with the chosen version.
    rootPackageJson.devDependencies[dep] = mostCommonVersion;
  });

  // Write updated root package.json
  fs.writeFileSync(
    rootPackageJsonPath,
    JSON.stringify(rootPackageJson, null, 2),
  );

  addWorkspaceOverrides(missingInRoot.map(({ dep }) => dep));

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
    '\nAdded to root package.json devDependencies and pnpm-workspace.yaml overrides:',
  );
  missingInRoot.forEach(({ dep }) => {
    const addedVersion = rootPackageJson.devDependencies[dep];

    console.log(`${dep}: ${addedVersion}`);
  });
}

// Adds a `$dep` override for each dependency, so every workspace uses the
// version of `dep` resolved at the root. Edits lines instead of dumping the
// parsed YAML, because a dump drops the comments in pnpm-workspace.yaml.
function addWorkspaceOverrides(deps: string[]) {
  if (deps.length === 0) {
    return;
  }

  const lines = fs
    .readFileSync('pnpm-workspace.yaml', 'utf8')
    .trimEnd()
    .split('\n');

  if (!lines.includes('overrides:')) {
    lines.push('overrides:');
  }

  const overridesIndex = lines.indexOf('overrides:');
  const nextTopLevelIndex = lines.findIndex(
    (line, index) => index > overridesIndex && /^[^\s#]/.test(line),
  );
  const overridesEndIndex =
    nextTopLevelIndex === -1 ? lines.length : nextTopLevelIndex;
  const newEntries: string[] = [];

  for (const dep of deps) {
    const entry = `  '${dep}': $${dep}`;
    const existingIndex = lines.findIndex(
      (line, index) =>
        index > overridesIndex &&
        index < overridesEndIndex &&
        getOverrideKey(line) === dep,
    );

    if (existingIndex === -1) {
      newEntries.push(entry);
    } else {
      lines[existingIndex] = entry;
    }
  }

  lines.splice(overridesIndex + 1, 0, ...newEntries);

  fs.writeFileSync('pnpm-workspace.yaml', `${lines.join('\n')}\n`);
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

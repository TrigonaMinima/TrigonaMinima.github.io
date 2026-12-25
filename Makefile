# Ruby from Homebrew. The system Ruby on macOS is too old for this site.
BREW_RUBY := /opt/homebrew/opt/ruby/bin
export PATH := $(if $(wildcard $(BREW_RUBY)),$(BREW_RUBY):)$(PATH)
export JEKYLL_ENV ?= production

VITEST := npx vitest run --config tests/vitest.config.mjs
# Playwright needs the port before the server starts.
FREE_PORT = $(shell node -e "const s=require('net').createServer().listen(0,()=>{console.log(s.address().port);s.close()})")

.PHONY: install serve build preview map lint typecheck test test-chaos test-stress test-e2e test-mutation audit test-all psi

install:       ## Install Ruby and Node packages
	bundle install
	npm ci

serve:         ## Write posts with live reload (original images)
	JEKYLL_ENV=development bundle exec jekyll serve

build:         ## Build the site as it is deployed (optimized images)
	bundle exec jekyll build --baseurl ""
	node scripts/optimize-site.mjs

preview: build ## Serve the built site on a free port
	node scripts/serve.mjs

map:           ## Rebuild the travel page world map (downloads the borders once)
	node scripts/build-world-map.mjs

lint:
	npx eslint scripts tests js

typecheck:
	npx tsc --noEmit

test: lint typecheck build
	$(VITEST) --coverage tests/functional tests/regression

test-chaos:
	$(VITEST) tests/chaos

test-stress:
	$(VITEST) tests/stress

test-e2e: build
	E2E_PORT=$(FREE_PORT) npx playwright test --config tests/playwright.config.mjs

test-mutation:
	npx stryker run tests/stryker.config.mjs

audit:         ## Check the npm lockfile for known vulnerabilities (needs osv-scanner)
	osv-scanner scan source --lockfile package-lock.json

test-all: audit test test-chaos test-stress test-e2e test-mutation

psi: build     ## Run Lighthouse on the budget pages and check the budgets
	node scripts/lighthouse.mjs

PROD := docker compose -f docker-compose.prod.yml
ORION := docker compose -f docker-compose.orion.yml

.DEFAULT_GOAL := help
.PHONY: help up down logs prod prod-down prod-logs orion orion-down orion-logs check e2e

help: ## List the commands
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-10s %s\n", $$1, $$2}'

up: ## Local: start with auto reload at http://localhost:9001
	docker compose up -d --build --renew-anon-volumes
	@echo "http://localhost:9001"

down: ## Local: stop and remove
	docker compose down

logs: ## Local: show the last 100 log lines
	docker compose logs --tail=100

prod: ## Production: build and start at http://localhost:8080
	$(PROD) up -d --build

prod-down: ## Production: stop and remove
	$(PROD) down

prod-logs: ## Production: show the last 100 log lines
	$(PROD) logs --tail=100

orion: ## On the orion server: build and start behind Traefik
	$(ORION) up -d --build

orion-down: ## On the orion server: stop and remove
	$(ORION) down

orion-logs: ## On the orion server: show the last 100 log lines
	$(ORION) logs --tail=100

check: ## Lint, format, architecture, types, tests, build, Compose files
	npm run lint
	npm run format:check
	npm run architecture
	npm run typecheck
	npm test -- --run
	npm run build
	docker compose config -q
	$(PROD) config -q
	$(ORION) config -q

e2e: ## Browser tests
	npm run e2e

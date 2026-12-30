.PHONY: start start-mock stop logs

start start-mock stop logs:
	@bash scripts/dev.sh $@

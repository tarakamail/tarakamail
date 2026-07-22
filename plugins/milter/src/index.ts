function register() {
    const plugin = this;
    plugin.loadMilterIni();
}

function loadMilterIni() {
    const plugin = this;

    plugin.cfg = plugin.config.get('milter.ini', {
        booleans: [
            '+enabled',               // plugins.cfg.main.enabled=true
            '-disabled',              // plugins.cfg.main.disabled=false
            '+feature_section.yes'    // plugins.cfg.feature_section.yes=true
        ]
    },
    function () {
        plugin.loadExampleIni();
    });
}

export { loadMilterIni, register }

const plugin = { loadMilterIni, register }
export default plugin

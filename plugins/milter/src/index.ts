function register() {
    const plugin = this;
    plugin.load_milter_ini();
}

function load_milter_ini() {
    const plugin = this;

    plugin.cfg = plugin.config.get('milter.ini', {
        booleans: [
            '+enabled',               // plugins.cfg.main.enabled=true
            '-disabled',              // plugins.cfg.main.disabled=false
            '+feature_section.yes'    // plugins.cfg.feature_section.yes=true
        ]
    },
    function () {
        plugin.load_example_ini();
    });
}

export { load_milter_ini, register }

const plugin = { load_milter_ini, register }
export default plugin

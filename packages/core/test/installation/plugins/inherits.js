// Modern contract: inheriting a file plugin requires an async register()
// that awaits inherits(); the parent is loaded through native dynamic import().
export async function register() {
    await this.inherits('base-plugin')
}

export function mainPluginMethod() {
    return 'main'
}

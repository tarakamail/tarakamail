import { fileURLToPath } from 'node:url'
import { createLdapTestServer } from '@tarakamail/test-fixtures'

export default async function setup(project) {
  const envDir = fileURLToPath(new URL('env', import.meta.url))
  const ldap = await createLdapTestServer(envDir)
  project.provide('ldapEndpoints', {
    host: ldap.host,
    ldapPort: ldap.ldapPort,
    ldapsPort: ldap.ldapsPort,
    ldapUrl: ldap.ldapUrl,
    ldapsUrl: ldap.ldapsUrl,
  })
  return () => ldap.close()
}

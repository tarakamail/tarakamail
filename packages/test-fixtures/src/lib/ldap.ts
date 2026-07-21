import { GenericContainer, Wait } from 'testcontainers'

export async function createLdapTestServer(contextDir) {
  const image = await GenericContainer.fromDockerfile(contextDir).build()
  const container = await image
    .withExposedPorts(389, 636)
    .withWaitStrategy(Wait.forLogMessage(/slapd starting/i))
    .start()
  const host = container.getHost()
  const ldapPort = container.getMappedPort(389)
  const ldapsPort = container.getMappedPort(636)
  return {
    host,
    ldapPort,
    ldapsPort,
    ldapUrl: `ldap://${host}:${ldapPort}`,
    ldapsUrl: `ldaps://${host}:${ldapsPort}`,
    close: () => container.stop(),
  }
}

export default { createLdapTestServer }

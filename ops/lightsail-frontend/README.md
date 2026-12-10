# Lightsail frontend deployment controls

These files are the source for the root-owned helpers installed under
`/opt/drooopy-deploy/`, `/usr/local/bin/`, `/usr/local/sbin/`, and
`/etc/logrotate.d/`. They accept only the fixed workflow operations and SHA,
build as `frontend-deployer`, and request a root activation that targets the
frontend service only.

The server copy is protected from the runtime accounts. Review these files and
the workflow before changing the production installation. Never add credentials
or a private key here.

`deployment_worker_lock.patch` is the small addition to the existing serialized
deploy worker that makes it share the Actions frontend lock. The worker remains
root-owned on Lightsail because it also handles the backend deployment queue.

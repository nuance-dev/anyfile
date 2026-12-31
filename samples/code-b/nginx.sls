{% set sites = salt['pillar.get']('sites', ['example.org']) %}

nginx:
  pkg.installed: []
  service.running:
    - enable: True
    - reload: True
    - require:
      - pkg: nginx

{% for site in sites %}
/etc/nginx/sites-enabled/{{ site }}:
  file.managed:
    - source: salt://nginx/files/site.conf.j2
    - template: jinja
    - mode: '0644'
    - context:
        site: {{ site }}
    - watch_in:
      - service: nginx
{% endfor %}

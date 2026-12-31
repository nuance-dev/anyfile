{% extends "layouts/main.volt" %}

{% block content %}
  <h1>{{ title|e }}</h1>

  {%- macro badge(text, kind) %}
    <span class="badge badge-{{ kind }}">{{ text|upper }}</span>
  {%- endmacro %}

  {% for post in page.items %}
    {% if loop.first %}<ul>{% endif %}
      <li>
        {{ link_to("posts/show/" ~ post.slug, post.title) }}
        {% if post.isDraft() %}{{ badge("draft", "quiet") }}{% endif %}
        {{ date("j M Y", post.created) }}
      </li>
    {% if loop.last %}</ul>{% endif %}
  {% elsefor %}
    {{ flashSession.output() }}
    <p>No posts yet.</p>
  {% endfor %}

  {% if page.current < page.last %}
    {{ link_to("posts?page=" ~ page.next, "Older") }}
  {% endif %}
{% endblock %}

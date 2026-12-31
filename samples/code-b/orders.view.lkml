view: orders {
  sql_table_name: shop.orders ;;
  drill_fields: [id, created_date, status]

  dimension: id {
    primary_key: yes
    type: number
    sql: ${TABLE}.id ;;
  }

  dimension_group: created {
    type: time
    timeframes: [raw, date, week, month, year]
    sql: ${TABLE}.created_at ;;
  }

  dimension: status {
    type: string
    sql: ${TABLE}.status ;;
    html: <b style="color: {% if value == 'late' %}crimson{% else %}inherit{% endif %}">{{ value }}</b> ;;
  }

  measure: count {
    type: count
  }

  measure: revenue {
    type: sum
    sql: ${TABLE}.total ;;
    value_format_name: eur
    filters: [status: "-cancelled"]
  }
}

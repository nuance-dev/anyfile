@import org.example.Invoice
@import org.example.Line

@param Invoice invoice
@param boolean paid = false

!{var total = invoice.lines().stream().mapToDouble(Line::amount).sum();}

@template.layout.page(title = "Invoice " + invoice.number(), content = @`
    <h1>Invoice ${invoice.number()}</h1>
    <table>
        @for(var line : ForSupport.of(invoice.lines()))
            <tr class="${line.isFirst() ? "first" : null}">
                <td>${line.get().text()}</td>
                <td>${line.get().amount()}</td>
            </tr>
        @endfor
    </table>
    @if(paid)
        <p>Thank you.</p>
    @elseif(total > 1000)
        <p>You may pay in two parts.</p>
    @else
        <p>Please pay ${total}.</p>
    @endif
`)

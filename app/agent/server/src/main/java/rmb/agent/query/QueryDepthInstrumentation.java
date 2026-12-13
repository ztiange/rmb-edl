package rmb.agent.query;

import java.util.List;

import org.springframework.graphql.server.WebGraphQlInterceptor;
import org.springframework.graphql.server.WebGraphQlRequest;
import org.springframework.graphql.server.WebGraphQlResponse;
import org.springframework.stereotype.Component;

import graphql.GraphQLError;
import graphql.GraphqlErrorBuilder;
import graphql.language.Field;
import graphql.language.OperationDefinition;
import graphql.language.Selection;
import graphql.language.SelectionSet;
import reactor.core.publisher.Mono;

/**
 * 查询深度限制（QV-R7、REV-QUERY-03）：根查询 → 关系 → 叶子字段，深度 ≤ 2。
 * 分页壳（EmployeePage/RolePage 的 items）是出站形状，不计关系层级。
 * 超限在执行前以标准 GraphQL errors 拒绝，不触发任何取数；分页上限由共享查询保证。
 */
@Component
public class QueryDepthInstrumentation implements WebGraphQlInterceptor {

    private static final int MAX_DEPTH = 2;

    @Override
    public Mono<WebGraphQlResponse> intercept(WebGraphQlRequest request, Chain chain) {
        graphql.language.Document document = graphql.parser.Parser.parse(request.getDocument());
        for (var definition : document.getDefinitions()) {
            if (definition instanceof OperationDefinition operation
                    && depthOf(operation.getSelectionSet(), 0) > MAX_DEPTH) {
                GraphQLError error = GraphqlErrorBuilder.newError()
                        .errorType(org.springframework.graphql.execution.ErrorType.BAD_REQUEST)
                        .message("查询层级过深，请收窄到两层以内")
                        .extensions(java.util.Map.of("code", "QUERY_TOO_DEEP"))
                        .build();
                graphql.ExecutionInput input = graphql.ExecutionInput.newExecutionInput()
                        .query(request.getDocument()).build();
                return Mono.just(new WebGraphQlResponse(
                        new org.springframework.graphql.support.DefaultExecutionGraphQlResponse(input,
                                graphql.ExecutionResult.newExecutionResult().errors(List.of(error)).build())));
            }
        }
        return chain.next(request);
    }

    private static int depthOf(SelectionSet selectionSet, int current) {
        if (selectionSet == null) {
            return current;
        }
        int deepest = current;
        for (Selection<?> selection : selectionSet.getSelections()) {
            if (selection instanceof Field field && field.getSelectionSet() != null) {
                int next = "items".equals(field.getName()) ? current : current + 1;
                deepest = Math.max(deepest, depthOf(field.getSelectionSet(), next));
            }
        }
        return deepest;
    }
}

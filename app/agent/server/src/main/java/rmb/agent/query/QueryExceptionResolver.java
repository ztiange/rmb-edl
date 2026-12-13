package rmb.agent.query;

import org.springframework.graphql.execution.DataFetcherExceptionResolverAdapter;
import org.springframework.graphql.execution.ErrorType;
import org.springframework.stereotype.Component;

import graphql.GraphQLError;
import graphql.GraphqlErrorBuilder;
import graphql.schema.DataFetchingEnvironment;
import rmb.app.common.ApiRejection;

/**
 * 泛化查询的错误契约（TECH-20261213-01）：业务拒绝映射为带稳定错误码的
 * GraphQL error，不携带受限数据；未预期异常统一为 INTERNAL_ERROR，不外泄细节。
 * 401/403 的令牌与账号门禁仍在 AuthInterceptor 以 HTTP 语义拒绝。
 */
@Component
public class QueryExceptionResolver extends DataFetcherExceptionResolverAdapter {

    @Override
    protected GraphQLError resolveToSingleError(Throwable ex, DataFetchingEnvironment env) {
        if (ex instanceof ApiRejection rejection) {
            return GraphqlErrorBuilder.newError(env)
                    .errorType(errorTypeOf(rejection.getStatus()))
                    .message(rejection.getMessage())
                    .extensions(java.util.Map.of("code", rejection.getCode()))
                    .build();
        }
        return GraphqlErrorBuilder.newError(env)
                .errorType(ErrorType.INTERNAL_ERROR)
                .message("查询失败，请稍后重试")
                .extensions(java.util.Map.of("code", "QUERY_FAILED"))
                .build();
    }

    private static ErrorType errorTypeOf(int status) {
        return switch (status) {
            case 400 -> ErrorType.BAD_REQUEST;
            case 403 -> ErrorType.FORBIDDEN;
            case 404 -> ErrorType.NOT_FOUND;
            default -> ErrorType.INTERNAL_ERROR;
        };
    }
}
